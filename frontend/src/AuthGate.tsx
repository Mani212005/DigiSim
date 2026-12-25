/**
 * @file AuthGate.tsx
 * @description Shows the app at once, signed in or not, with the sign-in card on top when asked for.
 */

import React from 'react';
import LoginPage from './components/LoginPage';
import { useAuth } from './hooks/useAuth';

/**
 * Render the app, never waiting for the server, plus the sign-in card.
 * @param props - App subtree
 * @returns The app and, when open, the card
 */
function AuthGate({ children }: { children: React.ReactNode }): React.ReactElement {
  const { signInOpen } = useAuth();
  return (
    <>
      {children}
      {signInOpen && <LoginPage />}
    </>
  );
}

export default AuthGate;
