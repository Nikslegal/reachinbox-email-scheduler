import "express";

declare global {
  namespace Express {
    interface User {
      id: string;
      googleId: string | null;
      username?: string | null;
      name: string | null;
      email: string;
      image: string | null;
    }
  }
}

export {};
declare module "express-session" {
  interface SessionData {
    slackOAuthState?: string;
    oauthFrontendOrigin?: string;
  }
}
