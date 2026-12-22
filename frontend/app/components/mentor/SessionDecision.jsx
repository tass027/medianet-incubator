'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import axiosAuth from '@/app/lib/axiosAuth';

const CHOICES = {
  accept: {
    decision: 'accepted',
    title:    'Accepter cette session ?',
    button:   'Accepter la session',
    color:    'bg-emerald-600 hover:bg-emerald-700',
    done:     'Session acceptée',
    doneText: 'Merci. La startup est prévenue.',
    other:    { path: 'decline', label: 'Je ne suis pas disponible' },
  },
  decline: {
    decision: 'declined',
    title:    'Décliner cette session ?',
    button:   'Décliner la session',
    color:    'bg-red-600 hover:bg-red-700',
    done:     'Session déclinée',
    doneText: 'La session est annulée et la startup est prévenue.',
    other:    { path: 'accept', label: 'Je veux plutôt accepter' },
  },
};

const ANSWERED = {
  accepted: 'Vous avez déjà accepté cette session.',
  declined: 'Vous avez déjà décliné cette session.',
};

function Card({ title, children }) {
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-[#0a1628] to-[#0c2d6b]">
      <div className="w-full max-w-lg bg-white rounded-3xl p-8 sm:p-10 shadow-2xl">
        <p className="text-xs font-semibold tracking-widest uppercase text-[#006d94] mb-2">Session de mentorat</p>
        <h1 className="text-2xl font-bold text-[#0a1628] mb-4">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex gap-4 py-2 border-b border-slate-100 last:border-0">
      <dt className="w-24 shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900 min-w-0 break-words">{children}</dd>
    </div>
  );
}

/**
 * Page ouverte depuis l'e-mail d'invitation.
 * Rien n'est envoyé avant le clic : un antivirus qui ouvre le lien ne répond pas à la place du mentor.
 */
export default function SessionDecision({ sessionId, choice }) {
  const { accessToken, isRefreshing } = useSelector((state) => state.auth);
  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState(null);
  const [problem, setProblem] = useState(null); // 'login' | 'forbidden' | 'notFound' | 'network'
  const [note,    setNote]    = useState('');
  const [sending, setSending] = useState(false);
  const [error,   setError]   = useState('');
  const [done,    setDone]    = useState(false);
  const [attempt, setAttempt] = useState(0);

  const c         = CHOICES[choice];
  const loginHref = `/internal/login?next=${encodeURIComponent(`/mentor/sessions/${sessionId}/${choice}`)}`;

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted || isRefreshing || !accessToken) return undefined;
    let active = true;
    axiosAuth.get(`/api/mentor/sessions/${encodeURIComponent(sessionId)}/invitation`)
      .then(({ data }) => {
        if (!active) return;
        setSession(data.data);
        setProblem(null);
      })
      .catch((err) => {
        if (!active) return;
        const status = err?.response?.status;
        setProblem({ 401: 'login', 403: 'forbidden', 404: 'notFound' }[status] || 'network');
      });
    return () => { active = false; };
  }, [mounted, isRefreshing, accessToken, sessionId, attempt]);

  const send = async () => {
    setSending(true);
    setError('');
    try {
      await axiosAuth.patch(`/api/mentor/sessions/${sessionId}/decision`, { decision: c.decision, note });
      setDone(true);
    } catch (err) {
      if (err?.response?.status === 401) setProblem('login');
      else setError(err?.response?.data?.message || "La réponse n'a pas pu être envoyée. Réessayez.");
    } finally {
      setSending(false);
    }
  };

  const linkClass = 'inline-block px-6 py-3 rounded-xl bg-[#1d6af4] text-white font-semibold';
  const text      = 'text-slate-600 leading-relaxed mb-6';

  if (done) {
    return (
      <Card title={c.done}>
        <p className={text}>{c.doneText}</p>
        <Link href="/dashboard/mentor/dashboard" className={linkClass}>Aller à mon espace</Link>
      </Card>
    );
  }

  if (mounted && !isRefreshing && (!accessToken || problem === 'login')) {
    return (
      <Card title="Connectez-vous pour répondre">
        <p className={text}>Cette invitation est personnelle. Après la connexion, vous reviendrez ici.</p>
        <Link href={loginHref} className={linkClass}>Se connecter</Link>
      </Card>
    );
  }

  if (problem === 'forbidden' || problem === 'notFound') {
    return (
      <Card title="Invitation introuvable">
        <p className={text}>
          Cette session n&apos;existe plus, ou elle est adressée à un autre compte. Vérifiez que vous êtes
          connecté avec l&apos;adresse qui a reçu l&apos;e-mail.
        </p>
        <Link href={loginHref} className={linkClass}>Changer de compte</Link>
      </Card>
    );
  }

  if (problem === 'network') {
    return (
      <Card title="Connexion impossible">
        <p className={text}>Le serveur ne répond pas pour le moment. Votre réponse n&apos;est pas envoyée.</p>
        <button type="button" onClick={() => { setProblem(null); setAttempt((n) => n + 1); }} className={linkClass}>
          Réessayer
        </button>
      </Card>
    );
  }

  if (!session) {
    return <Card title="Chargement..."><p className="text-slate-600">Nous ouvrons votre invitation.</p></Card>;
  }

  const date = new Date(session.date);
  const time = session.time || date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  const details = (
    <dl className="mb-6 rounded-xl bg-slate-50 px-4 py-2">
      <Row label="Thème">{session.title}</Row>
      <Row label="Startup">{session.startupName}</Row>
      <Row label="Date">
        {date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} à {time}
      </Row>
      <Row label="Durée">{session.duration} minutes</Row>
      <Row label="Lieu">{session.isOnline ? 'En ligne' : session.location || 'À confirmer'}</Row>
      {session.note && <Row label="Note">{session.note}</Row>}
    </dl>
  );

  if (!session.canAnswer) {
    return (
      <Card title="Réponse déjà enregistrée">
        <p className={text}>
          {ANSWERED[session.mentorStatus] || 'Cette session est terminée ou annulée.'} Pour changer, contactez l&apos;équipe MEDIANET.
        </p>
        {details}
        <Link href="/dashboard/mentor/dashboard" className={linkClass}>Aller à mon espace</Link>
      </Card>
    );
  }

  return (
    <Card title={c.title}>
      {details}
      {choice === 'decline' && (
        <label className="block mb-6 text-sm font-medium text-slate-700">
          Raison (facultatif)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-slate-900 font-normal"
          />
        </label>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button
          type="button"
          onClick={send}
          disabled={sending}
          className={`px-6 py-3 rounded-xl text-white font-semibold disabled:opacity-60 ${c.color}`}
        >
          {sending ? 'Envoi...' : c.button}
        </button>
        <Link href={`/mentor/sessions/${sessionId}/${c.other.path}`} className="text-sm text-slate-600 underline">
          {c.other.label}
        </Link>
      </div>
    </Card>
  );
}
