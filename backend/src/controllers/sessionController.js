// src/controllers/sessionController.js
const mongoose     = require('mongoose');
const Session      = require('../models/Session');
const User         = require('../models/User');
const Application  = require('../models/Application');
const notificationService = require('../services/notificationService');
const { sendSessionEmails } = require('../services/sessionEmailService');

// ─── HELPERS ─────────────────────────────────────────────────────────────────


function resolveStartupName(startup) {
  return (
    startup?.project?.startupName ||
    startup?.startupName          ||
    startup?.name                 ||
    'Startup'
  );
}

// Prévient le mentor et la startup ; un échec ne doit pas bloquer l'annulation
async function notifyCancelled(session) {
  const startup = await Application.findById(session.startupId).select('applicant').lean();
  const recipients = [
    session.mentorId   && { recipientId: session.mentorId,  recipientRole: 'mentor',  link: '/dashboard/mentor/dashboard' },
    startup?.applicant && { recipientId: startup.applicant, recipientRole: 'startup', link: '/dashboard/startup/status' },
  ].filter(Boolean);
  await Promise.all(recipients.map(to =>
    notificationService.create({
      ...to,
      type:  'session_cancelled',
      title: 'Session annulée',
      body:  `La session "${session.title}" a été annulée par l'incubateur.`,
      data:  { sessionId: session._id },
    }).catch(e => console.error('[sessions.update] notification:', e.message))
  ));
}

// ─── GET ALL ──────────────────────────────────────────────────────────────────

exports.getAll = async (req, res) => {
  try {
    const { type, status, startupId, mentorId } = req.query;
    const filter = {};
    if (type      && type   !== 'all') filter.type      = type;
    if (status    && status !== 'all') filter.status    = status;
    if (startupId) filter.startupId = startupId;
    if (mentorId)  filter.mentorId  = mentorId;

    const sessions = await Session.find(filter)
      .populate('mentorId',         'name email expertise company')
      .populate('startupId',        'project team startupName programmeName')
      .populate('selectedStartups', 'project programmeName')
      .sort({ date: 1 }).lean();

    res.json({ success: true, data: sessions });
  } catch (err) {
    console.error('[sessions.getAll]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── CREATE (workshop / conference / pitching / masterclass) ──────────────────

exports.create = async (req, res) => {
  try {
    const body       = req.body;
    const startupIds = (body.selectedStartups || []).filter(id => /^[0-9a-fA-F]{24}$/.test(id));
    const session    = await Session.create({ ...body, selectedStartups: startupIds, createdBy: req.user?._id });
    res.status(201).json({ success: true, data: session });
  } catch (err) {
    console.error('[sessions.create]', err);
    res.status(400).json({ success: false, message: err.message });
  }
};

// ─── UPDATE ───────────────────────────────────────────────────────────────────

exports.update = async (req, res) => {
  try {
    const before = await Session.findByIdAndUpdate(
      req.params.id, { $set: req.body }, { runValidators: true }
    ).lean();
    if (!before) return res.status(404).json({ success: false, message: 'Session introuvable.' });
    const session = await Session.findById(req.params.id).lean();

    if (session.type === 'mentoring' && session.status === 'cancelled' && before.status !== 'cancelled')
      await notifyCancelled(session);

    res.json({ success: true, data: session });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ─── DELETE ───────────────────────────────────────────────────────────────────

exports.remove = async (req, res) => {
  try {
    const s = await Session.findByIdAndDelete(req.params.id);
    if (!s) return res.status(404).json({ success: false, message: 'Session introuvable.' });
    res.json({ success: true, message: 'Session supprimée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── CREATE MENTORING (admin) — notify mentor + startup ───────────────────────

exports.createMentoring = async (req, res) => {
  try {
    const { mentorId, startupId, notifyMentor = true, notifyStartup = true, emailBody, ...rest } = req.body;

    if (!mentorId || !startupId)
      return res.status(400).json({ success: false, message: 'mentorId et startupId sont requis.' });

    const [mentor, startup] = await Promise.all([
      User.findById(mentorId).lean(),
      Application.findById(startupId).lean(),
    ]);
    if (!mentor)  return res.status(404).json({ success: false, message: 'Mentor introuvable.' });
    if (!startup) return res.status(404).json({ success: false, message: 'Startup introuvable.' });

    const session = await Session.create({
      ...rest,
      mentorId: mentor._id, startupId: startup._id,
      notifyMentor: Boolean(notifyMentor),
      mentorStatus: 'pending',
      createdBy: req.user?._id,
    });

    const startupName  = resolveStartupName(startup);
    const founderEmail = startup?.team?.founderEmail || startup?.email || null;
    const siteUrl      = process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:3000';
    const acceptUrl    = `${siteUrl}/mentor/sessions/${session._id}/accept`;
    const declineUrl   = `${siteUrl}/mentor/sessions/${session._id}/decline`;

    // ── Emails (non-blocking) ─────────────────────────────────────────────────
    sendSessionEmails({
      session: {
        ...session.toObject(), topic: rest.title,
        meetingLink: rest.meetLink || '',
        notes: rest.mentorNote || '',
        acceptUrl, declineUrl,
      },
      mentor,
      startup: { ...startup, email: founderEmail, name: startupName },
      notifyAdmin: false,
      notifyStartup: Boolean(notifyStartup),
      notifyMentor:  Boolean(notifyMentor),
      emailMessage: emailBody || '',
    }).catch(e => console.error('[sessions] email error:', e.message));

    // ── In-app notifications ──────────────────────────────────────────────────
    if (notifyMentor) {
      await notificationService.create({
        recipientId:   mentor._id,
        recipientRole: 'mentor',
        type:          'session_pending',
        title:         'Invitation — Session de mentorat',
        body:          `Vous êtes invité(e) à accompagner ${startupName} : "${rest.title}"`,
        link:          `/mentor/sessions/${session._id}/accept`,
        data:          { sessionId: session._id, startupName },
      });
    }

    if (notifyStartup && startup.applicant) {
      await notificationService.create({
        recipientId:   startup.applicant,
        recipientRole: 'startup',
        type:          'session_assigned',
        title:         'Session planifiée',
        body:          `Une session "${rest.title}" a été planifiée avec ${mentor.name}.`,
        link:          `/dashboard/startup/status`,
        data:          { sessionId: session._id, mentorName: mentor.name },
      });
    }

    const populated = await Session.findById(session._id)
      .populate('mentorId',  'name email expertise company')
      .populate('startupId', 'project team programmeName')
      .lean();

    res.status(201).json({ success: true, data: populated });
  } catch (err) {
    console.error('[sessions.createMentoring]', err);
    res.status(400).json({ success: false, message: err.message });
  }
};

// ─── MENTOR DECISION ─────────────────────────────────────────────────────────

// Un mentor répond une seule fois, et seulement à une session encore prévue
const AWAITING_ANSWER = {
  mentorStatus: { $in: ['pending', 'rescheduled'] },
  status:       { $nin: ['done', 'cancelled'] },
};

exports.mentorDecision = async (req, res) => {
  try {
    const { decision, note } = req.body || {};
    if (!['accepted', 'declined', 'rescheduled'].includes(decision))
      return res.status(400).json({ success: false, message: 'Décision invalide.' });
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(404).json({ success: false, message: 'Session introuvable.' });

    const newStatus = decision === 'accepted' ? 'upcoming' : decision === 'declined' ? 'cancelled' : 'pending';

    // Un mentor ne peut répondre qu'à ses propres sessions
    const isMentor = req.user.role === 'mentor';
    const own      = isMentor ? { _id: req.params.id, mentorId: req.user._id } : { _id: req.params.id };
    const filter   = isMentor ? { ...own, ...AWAITING_ANSWER } : own;

    const session = await Session.findOneAndUpdate(filter, {
      mentorStatus: decision, mentorDecisionAt: new Date(),
      mentorDecisionNote: String(note || '').slice(0, 1000), status: newStatus,
    }, { new: true })
      .populate('mentorId',  'name email')
      .populate('startupId', 'project team applicant')
      .lean();

    if (!session) {
      if (await Session.exists(own))
        return res.status(409).json({ success: false, message: 'Une réponse a déjà été donnée pour cette session.' });
      return res.status(404).json({ success: false, message: 'Session introuvable.' });
    }

    // Prévenir la startup et l'admin qui a créé la session
    const label = decision === 'accepted' ? 'accepté' : decision === 'declined' ? 'décliné' : 'proposé un autre créneau pour';
    const notif = {
      type:  decision === 'accepted' ? 'mentor_accepted' : decision === 'declined' ? 'mentor_declined' : 'session_pending',
      title: `Session ${decision === 'accepted' ? 'confirmée' : decision === 'declined' ? 'déclinée' : 'mise à jour'}`,
      body:  `${session.mentorId?.name || 'Le mentor'} a ${label} la session "${session.title}".`,
      data:  { sessionId: session._id, decision },
    };
    const recipients = [
      session.startupId?.applicant && { recipientId: session.startupId.applicant, recipientRole: 'startup', link: '/dashboard/startup/status' },
      isMentor && session.createdBy && { recipientId: session.createdBy, recipientRole: 'admin', link: '/dashboard/admin/sessions' },
    ].filter(Boolean);
    // La réponse est déjà enregistrée : une notification en échec ne doit pas l'annuler
    await Promise.all(recipients.map(to =>
      notificationService.create({ ...notif, ...to })
        .catch(e => console.error('[sessions.mentorDecision] notification:', e.message))
    ));

    res.json({ success: true, data: { _id: session._id, mentorStatus: session.mentorStatus, status: session.status } });
  } catch (err) {
    console.error('[sessions.mentorDecision]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET INVITATION (page ouverte depuis l'e-mail) ────────────────────────────

exports.getInvitation = async (req, res) => {
  try {
    const session = mongoose.isValidObjectId(req.params.id) &&
      await Session.findOne({ _id: req.params.id, mentorId: req.user._id })
        .populate('startupId', 'project team startupName name').lean();
    if (!session) return res.status(404).json({ success: false, message: 'Session introuvable.' });

    res.json({
      success: true,
      data: {
        _id:          session._id,
        title:        session.title,
        date:         session.date,
        time:         session.time,
        duration:     session.duration,
        isOnline:     session.isOnline,
        location:     session.location,
        note:         session.mentorNote,
        startupName:  resolveStartupName(session.startupId),
        mentorStatus: session.mentorStatus,
        canAnswer:    ['pending', 'rescheduled'].includes(session.mentorStatus) &&
                      !['done', 'cancelled'].includes(session.status),
      },
    });
  } catch (err) {
    console.error('[sessions.getInvitation]', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── GET MENTOR SESSIONS ──────────────────────────────────────────────────────

exports.getMentorSessions = async (req, res) => {
  try {
    const sessions = await Session.find({ mentorId: req.user._id })
      .populate('startupId', 'project team programmeName')
      .sort({ date: 1 }).lean();
    res.json({ success: true, data: sessions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ─── MENTOR CREATE OWN SESSION ────────────────────────────────────────────────

exports.mentorCreate = async (req, res) => {
  try {
    const { startupId, notifyStartup = true, emailBody, ...rest } = req.body;
    if (!startupId) return res.status(400).json({ success: false, message: 'startupId requis.' });

    const startup = await Application.findById(startupId).lean();
    if (!startup) return res.status(404).json({ success: false, message: 'Startup introuvable.' });

    const session = await Session.create({
      ...rest, mentorId: req.user._id, startupId: startup._id,
      notifyMentor: false, mentorStatus: 'accepted', status: 'upcoming',
      createdBy: req.user._id,
    });

    const startupName  = resolveStartupName(startup);
    const founderEmail = startup?.team?.founderEmail || startup?.email || null;

    sendSessionEmails({
      session: { ...session.toObject(), topic: rest.title, meetingLink: rest.meetLink || '', notes: '' },
      mentor:  req.user,
      startup: { ...startup, email: founderEmail, name: startupName },
      notifyAdmin: true, notifyStartup: Boolean(notifyStartup), notifyMentor: false,
      emailMessage: emailBody || '',
    }).catch(e => console.error('[sessions.mentorCreate] email:', e.message));

    if (notifyStartup && startup.applicant) {
      await notificationService.create({
        recipientId:   startup.applicant,
        recipientRole: 'startup',
        type:          'session_assigned',
        title:         'Nouvelle session planifiée',
        body:          `${req.user.name} a planifié "${rest.title}".`,
        link:          `/dashboard/startup/status`,
        data:          { sessionId: session._id, mentorName: req.user.name },
      });
    }

    const populated = await Session.findById(session._id)
      .populate('startupId', 'project team programmeName').lean();

    res.status(201).json({ success: true, data: populated });
  } catch (err) {
    console.error('[sessions.mentorCreate]', err);
    res.status(400).json({ success: false, message: err.message });
  }
};