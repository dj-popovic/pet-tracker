import { acceptInvitation, errorText, fieldErrors, unwrap } from '@pet-tracker/api-client';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { AuthCard } from '../components/AuthCard';
import { Button, Field, Notice } from '../components/ui';

/** For new operators and admins. Owners accept their invitation in the mobile app. */
export function AcceptInvitationPage() {
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: (body: { email: string; code: string; password: string }) =>
      unwrap(acceptInvitation({ body: { ...body, accept_terms: true } })),
    onSuccess: () => navigate('/prijava', { state: { passwordChanged: true } }),
  });
  const errors = fieldErrors(accept.error);
  return (
    <AuthCard title="Prihvatanje pozivnice">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          accept.mutate({
            email: String(form.get('email')),
            code: String(form.get('code')),
            password: String(form.get('password')),
          });
        }}
      >
        {accept.isError && <Notice kind="error">{errorText(accept.error)}</Notice>}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          hint="Adresa na koju je stigla pozivnica."
          error={errors.email}
          required
        />
        <Field
          label="Kod iz pozivnice"
          name="code"
          autoComplete="one-time-code"
          placeholder="XXXX-XXXX"
          required
          minLength={8}
        />
        <Field
          label="Nova lozinka"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="Najmanje 10 znakova."
          required
          minLength={10}
          maxLength={128}
        />
        <label className="flex items-start gap-3">
          <input type="checkbox" required className="accent-primary mt-0.5 size-5 shrink-0" />
          Prihvatam uslove korišćenja.
        </label>
        <Button busy={accept.isPending}>Postavi lozinku</Button>
      </form>
      <Link to="/prijava" className="text-primary text-center underline">
        Nazad na prijavu
      </Link>
    </AuthCard>
  );
}
