/**
 * Sign in / sign up, in one dialog.
 *
 * A dialog rather than a `/signin` route because auth here is contextual: it is
 * always reached from something the listener was already doing ("save this",
 * "add to a playlist"), and a route change would lose that place. Mounted once
 * in the shell; anything opens it through `useSession().prompt()`.
 */
import { signInWithPassword, signUp } from '@kp/api';
import { Button } from '@kp/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@kp/ui/dialog';
import { Input } from '@kp/ui/input';
import { Label } from '@kp/ui/label';
import { useState, type FormEvent } from 'react';

import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';

export function AuthDialog() {
  const { promptOpen, closePrompt } = useSession();

  return (
    <Dialog open={promptOpen} onOpenChange={(open) => (open ? null : closePrompt())}>
      <DialogContent className="sm:max-w-sm">
        {/*
         * Keyed on the open state so every open mounts a fresh form.
         *
         * A stale error from a mistyped password last time is confusing, and a
         * password left sitting in a field is worse. That used to be an effect
         * clearing four pieces of state when `promptOpen` turned true, which
         * ran a render after the dialog was already on screen — the old email
         * and password were briefly visible. A remount has no such gap.
         *
         * Keyed rather than conditionally rendered so the content is still
         * there to animate out on close.
         */}
        <AuthForm key={String(promptOpen)} onSignedIn={closePrompt} />
      </DialogContent>
    </Dialog>
  );
}

function AuthForm({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Where the confirmation went, once signup needs one. The form gives way to a
  // "check your email" page rather than a line under it: left editable, with
  // "Create account" still lit, it read as a form that had not gone through,
  // and the obvious next move — pressing it again — only sends another email.
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setMessage('');

    if (!email.trim() || !password) {
      setMessage('Enter your email and a password.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await signInWithPassword(supabase, email.trim(), password);
        if (error) setMessage(error.message);
        else onSignedIn();
      } else {
        const result = await signUp(supabase, email.trim(), password);
        if (result.error) setMessage(result.error);
        else if (result.exists) {
          setMode('signin');
          setMessage('That email already has an account. Sign in instead.');
        } else if (result.confirm) {
          setSentTo(email.trim());
          setPassword('');
        } else onSignedIn();
      }
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Check your email</DialogTitle>
          {/* Announced, as the one-line message it replaces was: the form,
              and the focused button with it, has just gone. */}
          <DialogDescription role="alert">
            We sent a confirmation link to <span className="text-foreground">{sentTo}</span>. Open
            it to finish creating your account, then sign in here.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* Focus moves here because the submit button that held it is gone;
              left alone it falls to the dialog, and a keyboard user starts over. */}
          <Button onClick={onSignedIn} autoFocus>
            Done
          </Button>
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              setSentTo(null);
              setMode('signup');
            }}
          >
            Wrong address? Use a different email.
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{mode === 'signin' ? 'Sign in' : 'Create an account'}</DialogTitle>
        <DialogDescription>
          Listening never needs an account. This is only so your saves follow you.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="auth-email">Email</Label>
          <Input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="auth-password">Password</Label>
          <Input
            id="auth-password"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {message ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {message}
          </p>
        ) : null}

        <Button type="submit" disabled={busy}>
          {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>

        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground"
          onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin');
            setMessage('');
          }}
        >
          {mode === 'signin' ? 'No account yet? Create one.' : 'Already have an account? Sign in.'}
        </button>
      </form>
    </>
  );
}
