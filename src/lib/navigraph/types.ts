import type { DeviceAuthorization, SignInOutcome } from './deviceFlow';

/** What the window knows of the Navigraph sign-in. The tokens stay in the main process. */
export interface NavigraphStatus {
  signedIn: boolean;
  /** The Navigraph account name, when the token carried one. */
  username: string | null;
}

/** What the sign-in view shows. The device code itself never leaves the main process. */
export type SignInStart =
  | ({ success: true } & Pick<
      DeviceAuthorization,
      'userCode' | 'verificationUri' | 'verificationUriComplete' | 'expiresInS'
    >)
  | { success: false };

/** How a sign-in ended; `cancelled` is the pilot leaving the sign-in view. */
export type SignInResult = SignInOutcome['kind'];
