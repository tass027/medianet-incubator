'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import ProtectedRoute from '@/app/components/common/ProtectedRoute';
import DashboardLayout from '@/app/components/layout/DashboardLayout';
import Modal from '@/app/components/common/Modal';
import axiosAuth from '@/app/lib/axiosAuth';

// ─── Icônes ───────────────────────────────────────────────────────────────────
const icone = (d, taille = 'w-5 h-5') => (
  <svg className={taille} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={d} />
  </svg>
);
const Icon = {
  search:   icone('M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z'),
  plus:     icone('M12 6v6m0 0v6m0-6h6m-6 0H6'),
  calendar: icone('M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z'),
  clock:    icone('M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z'),
  check:    icone('M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z'),
  refuse:   icone('M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z'),
  dateSm:   icone('M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z', 'w-4 h-4 shrink-0'),
  lieuSm:   icone('M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z M15 11a3 3 0 11-6 0 3 3 0 016 0z', 'w-4 h-4 shrink-0'),
  videoSm:  icone('M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z', 'w-4 h-4 shrink-0'),
  refresh:  icone('M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15', 'w-4 h-4'),
};

// ─── États affichés ───────────────────────────────────────────────────────────
const ETATS = {
  attente:   { label: 'En attente du mentor',   style: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  creneau:   { label: 'Autre créneau demandé',  style: 'bg-violet-100 dark:bg-violet-950 text-violet-800 dark:text-violet-300 border-violet-200 dark:border-violet-800' },
  acceptee:  { label: 'Acceptée',               style: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
  declinee:  { label: 'Déclinée',               style: 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800' },
  annulee:   { label: 'Annulée',                style: 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700' },
  terminee:  { label: 'Terminée',               style: 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800' },
};

const etatDe = (s) => {
  if (s.mentorStatus === 'declined') return 'declinee';
  if (s.status === 'cancelled')      return 'annulee';
  if (s.status === 'done')           return 'terminee';
  if (s.mentorStatus === 'accepted') return 'acceptee';
  return s.mentorStatus === 'rescheduled' ? 'creneau' : 'attente';
};
const annulable = (s) => ['attente', 'creneau', 'acceptee'].includes(etatDe(s));

const nomStartup = (s) => s.startupId?.project?.startupName || s.startupId?.startupName || 'Startup';
const nomMentor  = (s) => s.mentorId?.name || 'Mentor supprimé';
const initiales  = (nom) => nom.split(/\s+/).map(n => n[0]).join('').slice(0, 2).toUpperCase();
// La date est enregistrée à minuit UTC, l'heure est un champ à part
const dateFr     = (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const estLienWeb = (url) => /^https?:\/\//i.test(url || '');
const messageErreur = (e, defaut) => e.response?.data?.message || defaut;

const aujourdhui = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

const FORMULAIRE_VIDE = {
  mentorId: '', startupId: '', title: '', date: '', time: '', duration: 60,
  isOnline: true, meetLink: '', location: '', mentorNote: '', notifyStartup: true,
};

const CHAMP = 'w-full px-4 py-2.5 text-sm bg-white border border-gray-200 dark:border-gray-700 dark:bg-[#0f172a] dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006d94]/40 focus:border-[#006d94] transition-all';
const BOUTON = 'flex items-center justify-center gap-2 px-5 py-2.5 bg-[#006d94] hover:bg-[#00526e] text-white text-sm font-semibold rounded-xl shadow hover:shadow-lg transition-all whitespace-nowrap disabled:opacity-60';

function CarteStatistique({ label, valeur, icone, accent }) {
  return (
    <div className={`rounded-2xl p-5 border transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${accent}`}>
      <div className="mb-3 p-2 w-fit rounded-xl bg-white/60 dark:bg-black/30">{icone}</div>
      <p className="text-2xl font-bold text-gray-900 dark:text-white mb-0.5">{valeur}</p>
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">{label}</p>
    </div>
  );
}

// ─── Page principale ──────────────────────────────────────────────────────────
export default function PageSessionsAdmin() {
  return (
    <ProtectedRoute allowedRoles={['admin']}>
      <DashboardLayout>
        <SessionsMentorat />
      </DashboardLayout>
    </ProtectedRoute>
  );
}

function SessionsMentorat() {
  const [sessions,   setSessions]   = useState([]);
  const [chargement, setChargement] = useState(true);
  const [erreur,     setErreur]     = useState('');
  const [recherche,  setRecherche]  = useState('');
  const [fEtat,      setFEtat]      = useState('tous');
  const [formOuvert, setFormOuvert] = useState(false);
  const [toast,      setToast]      = useState(null);

  const charger = useCallback(async () => {
    try {
      const { data } = await axiosAuth.get('/api/admin/sessions', { params: { type: 'mentoring' } });
      setSessions(data.data || []);
      setErreur('');
    } catch (e) {
      setErreur(messageErreur(e, 'Impossible de charger les sessions.'));
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const total = useMemo(() => {
    const n = { attente: 0, creneau: 0, acceptee: 0, declinee: 0, annulee: 0, terminee: 0 };
    sessions.forEach(s => { n[etatDe(s)] += 1; });
    return n;
  }, [sessions]);

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return sessions.filter(s =>
      (fEtat === 'tous' || etatDe(s) === fEtat) &&
      (!q || [s.title, nomMentor(s), nomStartup(s)].some(v => v?.toLowerCase().includes(q)))
    );
  }, [sessions, recherche, fEtat]);

  const annuler = async (s) => {
    if (!confirm(`Annuler la session "${s.title}" ? Le mentor et la startup seront prévenus.`)) return;
    try {
      await axiosAuth.patch(`/api/admin/sessions/${s._id}`, { status: 'cancelled' });
      setToast({ ok: true, msg: 'Session annulée' });
      charger();
    } catch (e) {
      setToast({ ok: false, msg: messageErreur(e, "Erreur lors de l'annulation") });
    }
  };

  const apresCreation = (mentor) => {
    setFormOuvert(false);
    setToast({ ok: true, msg: `Session proposée à ${mentor}` });
    charger();
  };

  return (
    <div className="space-y-8">
      {toast && (
        <div role="status" className={`fixed top-6 right-6 z-[100] px-5 py-3.5 rounded-2xl shadow-2xl text-sm font-semibold text-white ${toast.ok ? 'bg-emerald-600' : 'bg-red-600'}`}>
          {toast.msg}
        </div>
      )}

      {/* ── En-tête ── */}
      <div className="rounded-3xl p-6 sm:p-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6"
        style={{ background: 'linear-gradient(135deg,#00526e 0%,#006d94 50%,#0088ba 100%)' }}>
        <div>
          <h1 className="text-3xl sm:text-4xl font-bold text-white mb-2 tracking-tight">Sessions de mentorat</h1>
          <p className="text-blue-100 sm:text-lg font-medium">Proposez une session à un mentor et suivez sa réponse</p>
        </div>
        <button onClick={() => setFormOuvert(true)}
          className="flex items-center justify-center gap-2 px-5 py-3 bg-white text-[#00526e] hover:bg-blue-50 text-sm font-semibold rounded-xl shadow transition-all whitespace-nowrap">
          {Icon.plus} Proposer une session
        </button>
      </div>

      {/* ── Statistiques ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <CarteStatistique label="Total sessions" valeur={chargement ? '—' : sessions.length}
          icone={<span className="text-slate-600 dark:text-slate-300">{Icon.calendar}</span>} accent="bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700" />
        <CarteStatistique label="En attente" valeur={chargement ? '—' : total.attente + total.creneau}
          icone={<span className="text-amber-600 dark:text-amber-400">{Icon.clock}</span>} accent="bg-amber-50 dark:bg-amber-900/30 border-amber-100 dark:border-amber-800" />
        <CarteStatistique label="Acceptées" valeur={chargement ? '—' : total.acceptee}
          icone={<span className="text-emerald-600 dark:text-emerald-400">{Icon.check}</span>} accent="bg-emerald-50 dark:bg-emerald-900/30 border-emerald-100 dark:border-emerald-800" />
        <CarteStatistique label="Déclinées" valeur={chargement ? '—' : total.declinee}
          icone={<span className="text-red-600 dark:text-red-400">{Icon.refuse}</span>} accent="bg-red-50 dark:bg-red-900/30 border-red-100 dark:border-red-800" />
      </div>

      {/* ── Filtres ── */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Icon.search}</span>
          <input value={recherche} onChange={e => setRecherche(e.target.value)} aria-label="Rechercher une session"
            placeholder="Rechercher un titre, un mentor, une startup…" className={`${CHAMP} !pl-11`} />
        </div>
        <select value={fEtat} onChange={e => setFEtat(e.target.value)} aria-label="Filtrer par état" className={`${CHAMP} sm:!w-60`}>
          <option value="tous">Tous les états</option>
          {Object.entries(ETATS).map(([id, e]) => <option key={id} value={id}>{e.label}</option>)}
        </select>
      </div>

      {erreur && (
        <div role="alert" className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
          <p className="text-sm">{erreur}</p>
          <button onClick={charger} className="flex items-center gap-1.5 text-xs font-semibold hover:underline">{Icon.refresh} Réessayer</button>
        </div>
      )}

      {/* ── Liste ── */}
      {chargement ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-56 rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-[#1e293b] animate-pulse" />
          ))}
        </div>
      ) : visibles.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibles.map(s => <CarteSession key={s._id} session={s} onAnnuler={() => annuler(s)} />)}
        </div>
      ) : !erreur && (
        <div className="rounded-2xl p-12 text-center bg-white dark:bg-[#1e293b] border border-gray-100 dark:border-gray-800">
          <div className="w-fit mx-auto mb-4 text-gray-400">{Icon.calendar}</div>
          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Aucune session trouvée</h3>
          <p className="text-gray-600 dark:text-gray-400">
            {sessions.length ? 'Ajustez la recherche ou le filtre.' : 'Proposez une première session à un mentor.'}
          </p>
        </div>
      )}

      {formOuvert && <FormulaireSession onFermer={() => setFormOuvert(false)} onCree={apresCreation} />}
    </div>
  );
}

// ─── Carte session ────────────────────────────────────────────────────────────
function CarteSession({ session: s, onAnnuler }) {
  const etat = ETATS[etatDe(s)];
  return (
    <article className="flex flex-col bg-white dark:bg-[#1e293b] rounded-2xl border border-gray-100 dark:border-gray-800 p-5 transition-all hover:-translate-y-0.5 hover:shadow-xl">
      <span className={`w-fit text-xs font-semibold px-2.5 py-1 rounded-lg border mb-3 ${etat.style}`}>{etat.label}</span>
      <h3 className="text-base font-bold text-gray-900 dark:text-white leading-snug mb-4 break-words">{s.title}</h3>

      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 shrink-0 rounded-xl bg-gradient-to-br from-[#006d94] to-[#0088ba] flex items-center justify-center text-white font-bold text-sm">
          {initiales(nomMentor(s))}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{nomMentor(s)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">pour {nomStartup(s)}</p>
        </div>
      </div>

      <div className="space-y-1.5 text-sm text-gray-600 dark:text-gray-300">
        <p className="flex items-center gap-2">{Icon.dateSm} {dateFr(s.date)}{s.time && ` à ${s.time}`} · {s.duration} min</p>
        <p className="flex items-center gap-2 min-w-0">
          {s.isOnline ? Icon.videoSm : Icon.lieuSm}
          {!s.isOnline ? <span className="truncate">{s.location || 'Lieu à préciser'}</span>
            : estLienWeb(s.meetLink)
              ? <a href={s.meetLink} target="_blank" rel="noopener noreferrer" className="truncate text-[#006d94] dark:text-sky-400 hover:underline">Lien de la réunion</a>
              : 'En ligne, lien à préciser'}
        </p>
      </div>

      {s.mentorDecisionNote && (
        <p className="mt-4 p-3 rounded-xl bg-gray-50 dark:bg-gray-800 text-sm text-gray-700 dark:text-gray-300 break-words">
          <span className="font-semibold">Réponse du mentor :</span> {s.mentorDecisionNote}
        </p>
      )}

      {annulable(s) && (
        <div className="mt-auto pt-4">
          <button onClick={onAnnuler}
            className="w-full px-4 py-2 text-sm font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950 rounded-xl transition-all">
            Annuler la session
          </button>
        </div>
      )}
    </article>
  );
}

// ─── Formulaire ───────────────────────────────────────────────────────────────
function Champ({ label, children }) {
  return (
    <label className="block">
      <span className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">{label}</span>
      {children}
    </label>
  );
}

function FormulaireSession({ onFermer, onCree }) {
  const [form,     setForm]     = useState(FORMULAIRE_VIDE);
  const [mentors,  setMentors]  = useState(null);
  const [startups, setStartups] = useState(null);
  const [envoi,    setEnvoi]    = useState(false);
  const [erreur,   setErreur]   = useState('');

  useEffect(() => {
    Promise.all([axiosAuth.get('/api/admin/mentors'), axiosAuth.get('/api/admin/startups')])
      .then(([m, s]) => { setMentors(m.data.data || []); setStartups(s.data.data || []); })
      .catch(e => setErreur(messageErreur(e, 'Impossible de charger les mentors et les startups.')));
  }, []);

  const maj = (champ) => (e) => {
    const valeur = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm(f => ({ ...f, [champ]: valeur }));
  };

  // Un mentor sans compte ne pourrait pas se connecter pour répondre
  const invitables = (mentors || []).filter(m => m.hasAccount);
  const sansCompte = (mentors || []).length - invitables.length;

  const envoyer = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur('');
    try {
      await axiosAuth.post('/api/admin/mentoring-sessions', {
        ...form,
        type:     'mentoring',
        status:   'pending',
        title:    form.title.trim(),
        duration: Number(form.duration),
        meetLink: form.isOnline ? form.meetLink.trim() : '',
        location: form.isOnline ? '' : form.location.trim(),
        notifyMentor: true,
      });
      onCree(invitables.find(m => m._id === form.mentorId)?.name || 'ce mentor');
    } catch (err) {
      setErreur(messageErreur(err, "La session n'a pas pu être créée."));
      setEnvoi(false);
    }
  };

  return (
    <Modal isOpen onClose={onFermer} title="Proposer une session" size="lg" closeOnClickOutside={false}>
      <form onSubmit={envoyer} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <Champ label="Mentor">
            <select required value={form.mentorId} onChange={maj('mentorId')} disabled={!mentors} className={CHAMP}>
              <option value="">{mentors ? 'Choisir un mentor' : 'Chargement…'}</option>
              {invitables.map(m => <option key={m._id} value={m._id}>{m.name}</option>)}
            </select>
          </Champ>
          <Champ label="Startup">
            <select required value={form.startupId} onChange={maj('startupId')} disabled={!startups} className={CHAMP}>
              <option value="">{startups ? 'Choisir une startup' : 'Chargement…'}</option>
              {(startups || []).map(s => <option key={s._id || s.id} value={s._id || s.id}>{s.name}</option>)}
            </select>
          </Champ>
        </div>
        {sansCompte > 0 && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {sansCompte} mentor{sansCompte > 1 ? 's' : ''} du catalogue sans compte utilisateur : non proposé{sansCompte > 1 ? 's' : ''} ici.
          </p>
        )}

        <Champ label="Sujet de la session">
          <input required pattern=".*\S.*" maxLength={200} value={form.title} onChange={maj('title')} placeholder="Ex. Préparer le pitch investisseurs" className={CHAMP} />
        </Champ>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="col-span-2 sm:col-span-1">
            <Champ label="Date"><input required type="date" min={aujourdhui()} value={form.date} onChange={maj('date')} className={CHAMP} /></Champ>
          </div>
          <Champ label="Heure"><input required type="time" value={form.time} onChange={maj('time')} className={CHAMP} /></Champ>
          <Champ label="Durée">
            <select value={form.duration} onChange={maj('duration')} className={CHAMP}>
              {[30, 45, 60, 90, 120].map(d => <option key={d} value={d}>{d} min</option>)}
            </select>
          </Champ>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <Champ label="Format">
            <select value={form.isOnline ? 'ligne' : 'place'} onChange={e => setForm(f => ({ ...f, isOnline: e.target.value === 'ligne' }))} className={CHAMP}>
              <option value="ligne">En ligne</option>
              <option value="place">Sur place</option>
            </select>
          </Champ>
          <div className="sm:col-span-2">
            {form.isOnline ? (
              <Champ label="Lien de la réunion (facultatif)">
                <input type="url" pattern="https?://.+" title="Un lien qui commence par https://" value={form.meetLink} onChange={maj('meetLink')} placeholder="https://meet.google.com/…" className={CHAMP} />
              </Champ>
            ) : (
              <Champ label="Lieu"><input required value={form.location} onChange={maj('location')} placeholder="Salle, adresse…" className={CHAMP} /></Champ>
            )}
          </div>
        </div>

        <Champ label="Message pour le mentor (facultatif)">
          <textarea rows={3} maxLength={1000} value={form.mentorNote} onChange={maj('mentorNote')} placeholder="Ce que la startup attend de cette session" className={CHAMP} />
        </Champ>

        <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={form.notifyStartup} onChange={maj('notifyStartup')} className="w-4 h-4 accent-[#006d94]" />
          Prévenir aussi la startup dès maintenant
        </label>

        {erreur && <p role="alert" className="p-3 rounded-xl text-sm bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300">{erreur}</p>}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
          <button type="button" onClick={onFermer} className="px-5 py-2.5 text-sm font-semibold text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-xl transition-all">
            Fermer
          </button>
          <button type="submit" disabled={envoi || !mentors || !startups} className={BOUTON}>
            {envoi ? 'Envoi…' : 'Envoyer la proposition'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
