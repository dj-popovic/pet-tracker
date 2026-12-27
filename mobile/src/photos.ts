import { uploadPhoto, type UploadPhotoData } from '@pet-tracker/api-client';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { readFile } from './platform/file';
import { session } from './session';

/** The server keeps no more than this. */
const MAX_SIDE = 2048;

export type PhotoFrom = 'camera' | 'library';

export class CameraRefused extends Error {}

/** Returns `null` when the user gives up. */
export async function pickPhoto(from: PhotoFrom): Promise<ImagePicker.ImagePickerAsset | null> {
  if (from === 'camera') {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) throw new CameraRefused();
  }
  const open =
    from === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await open({ mediaTypes: ['images'] });
  return result.assets?.[0] ?? null;
}

/** Sent smaller and as JPEG: phones also take HEIC photos, which the server does not read. */
export async function sendPhoto(petId: string, photo: ImagePicker.ImagePickerAsset) {
  const context = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > MAX_SIDE) {
    context.resize(photo.width >= photo.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const image = await context.renderAsync();
  const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  const form = new FormData();
  form.append('file', await readFile(uri));
  return session.request((options) =>
    uploadPhoto({
      ...options,
      path: { pet_id: petId },
      // Already a form. The generated code would turn a native file into text.
      body: form as unknown as UploadPhotoData['body'],
      bodySerializer: (body: unknown) => body,
    }),
  );
}
