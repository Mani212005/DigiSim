/**
 * @file LoginPage.tsx
 * @description The window to sign in or make an account, shown over the canvas, which stays loaded behind
 * it so that a guest's circuit is still there afterwards. Closing it goes back to
 * working as a guest.
 */

import React, { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { MIN_PASSWORD_LENGTH } from '../logic/passwordKey';
import type { LoginMode } from '../types';
import { Dialog } from '../ui/Dialog';
import './LoginPage.css';

/**
 * The sign-in window.
 * @returns Fields for email and password, and a way back to working as a guest
 */
function LoginPage(): React.ReactElement {
  const { login, signup, closeSignIn } = useAuth();
  const [mode, setMode] = useState<LoginMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /**
   * Submit credentials to the active mode's endpoint.
   * @param event - Form submit event
   */
  const onSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await (mode === 'login' ? login(email, password) : signup(email, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const isNew = mode === 'signup';
  return (
    <Dialog title={isNew ? 'Create an account' : 'Sign in'} size="small" isForm onClose={closeSignIn}>
      <div className="dialog__body sign-in">
        <p>{isNew ? 'It is free, and keeps your circuits.' : 'Then your circuits are kept, and open on any device.'}</p>
        <form onSubmit={onSubmit}>
          <label className="dialog__field">
            Email
            <input className="dialog__input" type="email" value={email} autoComplete="email" autoFocus required onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="dialog__field">
            Password
            <input
              className="dialog__input"
              type="password"
              value={password}
              autoComplete={isNew ? 'new-password' : 'current-password'}
              minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
              required
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="dialog__problem" role="alert">{error}</p>}
          {isNew && (
            <p>
              Use at least {MIN_PASSWORD_LENGTH} characters and keep it somewhere safe. A lost
              password cannot be reset yet.
            </p>
          )}
          <button className="dialog__button dialog__button--main" type="submit" disabled={busy}>
            {busy ? 'One moment' : isNew ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button type="button" className="dialog__button" onClick={closeSignIn} disabled={busy}>
          Keep working as a guest
        </button>
        <button
          type="button"
          className="sign-in__switch"
          onClick={() => {
            setMode(isNew ? 'login' : 'signup');
            setError(null);
          }}
        >
          {isNew ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>
      </div>
    </Dialog>
  );
}

export default LoginPage;
