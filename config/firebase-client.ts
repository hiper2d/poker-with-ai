/**
 * The public web config of the Firebase project, for pages that listen to their own view of a table. Public by
 * design: what a browser may read is decided by the rules of the database, not by these values.
 */
export const FIREBASE_WEB_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
};

export const CAN_LISTEN = Object.values(FIREBASE_WEB_CONFIG).every(Boolean);
