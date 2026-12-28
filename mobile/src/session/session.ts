import {
  ApiError,
  unwrap,
  type LoginOut,
  type TokensOut,
  type UserOut,
} from '@pet-tracker/api-client';

/** Kept in the phone's Keychain / Keystore. */
export type StoredSession = { refreshToken: string; user: UserOut };

export type SessionStorage = {
  read(): Promise<StoredSession | null>;
  write(session: StoredSession | null): Promise<void>;
};

export type AuthApi = {
  login(body: { email: string; password: string; totp_code?: string }): Promise<LoginOut>;
  refresh(refreshToken: string): Promise<TokensOut>;
  logout(refreshToken: string): Promise<unknown>;
};

export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut'; expired: boolean }
  | { status: 'signedIn'; user: UserOut };

type ApiCall<T> = (options: {
  headers: { Authorization: string };
}) => Promise<{ data?: T; error?: unknown; response?: Response }>;

/**
 * The login on this phone.
 *
 * Only the server's refusal ends it. Without a connection the user stays logged in, because a
 * phone that logged itself out would stop receiving alarms.
 */
export class Session {
  private state: SessionState = { status: 'loading' };
  private stored: StoredSession | null = null;
  private accessToken: string | null = null;
  private refreshing: Promise<string> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly storage: SessionStorage;
  private readonly api: AuthApi;

  constructor(storage: SessionStorage, api: AuthApi) {
    this.storage = storage;
    this.api = api;
  }

  getState = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async restore(): Promise<void> {
    this.stored = await this.storage.read().catch(() => null);
    this.setState(
      this.stored
        ? { status: 'signedIn', user: this.stored.user }
        : { status: 'signedOut', expired: false },
    );
  }

  /** `code` is the second step, which only the staff has. */
  async login(email: string, password: string, code?: string): Promise<void> {
    const { user, tokens } = await this.api.login({
      email,
      password,
      ...(code !== undefined && { totp_code: code }),
    });
    if (!tokens) throw new ApiError('unknown');
    await this.save({ refreshToken: tokens.refresh_token, user });
    this.accessToken = tokens.access_token;
    this.setState({ status: 'signedIn', user });
  }

  /** Fails without a connection: the server must also stop sending alarms to this phone. */
  async logout(): Promise<void> {
    // A refresh in progress would otherwise bring the login back.
    await this.refreshing?.catch(() => undefined);
    if (this.stored) await this.api.logout(this.stored.refreshToken);
    await this.end(false);
  }

  /** Keep the stored user in step with the server. */
  async updateUser(user: UserOut): Promise<void> {
    if (!this.stored) return;
    await this.save({ ...this.stored, user });
    this.setState({ status: 'signedIn', user });
  }

  /** Make an API call as the logged-in user, renewing the access token when it has expired. */
  async request<T>(call: ApiCall<T>): Promise<T> {
    const token = this.accessToken ?? (await this.renew());
    try {
      return await this.send(call, token);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    // Another call may have renewed it in the meantime.
    const current = this.accessToken;
    return this.send(call, current && current !== token ? current : await this.renew());
  }

  /** For the live connection, which has its own way of sending the login. */
  token(): Promise<string> {
    return this.accessToken === null ? this.renew() : Promise.resolve(this.accessToken);
  }

  /** The server refused the token that `token` gave. The next one is a new one. */
  tokenRefused(): void {
    this.accessToken = null;
  }

  private send<T>(call: ApiCall<T>, token: string): Promise<T> {
    return unwrap(call({ headers: { Authorization: `Bearer ${token}` } }));
  }

  /** One renewal at a time: a refresh token is meant to be used once. */
  private renew(): Promise<string> {
    this.refreshing ??= this.doRenew().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRenew(): Promise<string> {
    const stored = this.stored;
    if (!stored) throw new ApiError('not_authenticated', 401);
    let tokens: TokensOut;
    try {
      tokens = await this.api.refresh(stored.refreshToken);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) await this.end(true);
      throw error;
    }
    await this.save({ ...stored, refreshToken: tokens.refresh_token });
    this.accessToken = tokens.access_token;
    return tokens.access_token;
  }

  private async save(session: StoredSession | null): Promise<void> {
    this.stored = session;
    await this.storage.write(session);
  }

  private async end(expired: boolean): Promise<void> {
    this.accessToken = null;
    await this.save(null);
    this.setState({ status: 'signedOut', expired });
  }

  private setState(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
