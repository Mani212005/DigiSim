/**
 * @file LoginPage.tsx
 * @description Sign-in and sign-up card shown over the canvas, which stays loaded behind
 * it so that a guest's circuit is still there afterwards. Closing it goes back to
 * working as a guest.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { MIN_PASSWORD_LENGTH } from '../logic/passwordKey';
import type { GlassFieldProps, LoginMode } from '../types';
import './LoginPage.css';

/**
 * Floating-label input field with glow-ring focus.
 * @param props - Field id, type, label, value, change handler, autocomplete hint and shortest value
 * @returns Rendered field
 */
function GlassField({
  id,
  type,
  label,
  value,
  onChange,
  autoComplete,
  minLength,
}: GlassFieldProps): React.ReactElement {
  return (
    <div className="glass-field">
      <input
        id={id}
        type={type}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        minLength={minLength}
        placeholder=" "
        required
      />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

/**
 * Login/signup card with mode toggle, guest entry, and loading/error states.
 * @returns Rendered login page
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

  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.querySelector('input')?.focus();
    // Capture phase, so the canvas shortcuts behind the card never see typing or Escape.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeSignIn();
      if (event.key === 'Tab') {
        const stops = Array.from(
          card.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? []
        );
        const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
        if (document.activeElement === edge) {
          event.preventDefault();
          (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
        }
      }
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [closeSignIn]);

  return (
    <div className="login-page" role="dialog" aria-modal="true" aria-label="Sign in">
      <div className="glass-card" ref={card}>
        <div className="glass-card__brand">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect x="5" y="5" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="12" cy="12" r="2.6" fill="currentColor" />
          </svg>
          <h1>DigiSim</h1>
          <p>{mode === 'login' ? 'Sign in to save your circuits' : 'Create a free account'}</p>
        </div>

        <form onSubmit={onSubmit}>
          <GlassField
            id="email"
            type="email"
            label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          <GlassField
            id="password"
            type="password"
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
          />
          {mode === 'signup' && (
            <p className="glass-hint">
              Use at least {MIN_PASSWORD_LENGTH} characters and keep it somewhere safe. A lost
              password cannot be reset yet.
            </p>
          )}

          {error && <div className="glass-error" role="alert">{error}</div>}

          <button className="glass-submit" type="submit" disabled={busy}>
            {busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <button className="glass-guest" onClick={closeSignIn} disabled={busy}>
          Keep working as a guest
        </button>

        <button
          className="glass-switch"
          onClick={() => {
            setMode(mode === 'login' ? 'signup' : 'login');
            setError(null);
          }}
        >
          {mode === 'login'
            ? 'New here? Create an account'
            : 'Already have an account? Sign in'}
        </button>
      </div>
    </div>
  );
}

export default LoginPage;
