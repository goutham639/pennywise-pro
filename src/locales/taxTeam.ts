export const taxTeamEn = {
  taxTeamPage: {
    title: 'My Tax Team',
    sectionsLabel: 'My Tax Team sections',
    messages: 'Messages',
    appointments: 'Appointments',
    taxAdvisorAssigned: 'Tax Advisor Assigned',
    assigningAdvisor: "We're assigning your tax advisor — you'll be notified when it's done.",
    advisor: {
      role: 'Advisor',
      online: 'Online',
      offline: 'Offline',
      fallbackName: 'your tax advisor',
    },
    form: {
      title: 'Send a New Inquiry',
      lockedNotice: 'Sending new inquiries will unlock as soon as your tax advisor is assigned.',
      subjectLabel: 'Subject',
      subjectPlaceholder: 'e.g., Home office expense deduction for T2125',
      messageLabel: 'Message',
      messagePlaceholder: 'Share your question or context for your assigned tax administrator…',
      sinNotice:
        'Please avoid including your Social Insurance Number (SIN) or banking passwords in email inquiries. Upload tax slips through Documents & AI instead.',
      submitButton: 'Send Inquiry',
      submittingButton: 'Sending…',
      errors: {
        subjectRequired: 'Please enter a subject for your inquiry.',
        subjectTooLong: 'Subject must be {{max}} characters or fewer.',
        messageRequired: 'Please enter your question or message for your tax team.',
        messageTooLong: 'Message must be {{max}} characters or fewer.',
        submitFailed: 'Unable to send your inquiry right now. Please try again.',
      },
    },
    inquiries: {
      title: 'My Inquiries ({{count}})',
      emptyTitle: 'No inquiries yet',
      emptyDescription:
        'Use the form on the left whenever you have a question for your assigned tax administrator. All replies will appear here.',
      sentOn: 'Sent {{date}}',
      adminReply: 'Administrator Reply',
    },
    status: {
      open: 'Open',
      answered: 'Answered',
      closed: 'Closed',
    },
    emailStatus: {
      sent: 'Email sent',
      failed: 'Email failed',
      skipped: 'Email skipped',
      not_configured: 'In-portal only',
    },
    appointmentStatus: {
      Confirmed: 'Confirmed',
      Pending: 'Pending',
      Cancelled: 'Cancelled',
      Rescheduled: 'Rescheduled',
      Past: 'Past',
    },
    appointmentsView: {
      confirmedBannerTitle: 'Your consultation is confirmed.',
      confirmedBannerMessage: "You're scheduled with {{advisor}} on {{date}} at {{time}}.",
      formTitle: 'Request an Appointment',
      assignedAdminLabel: 'Assigned Tax Administrator:',
      lockedNotice: 'Appointment booking will unlock as soon as your tax advisor is assigned.',
      dateLabel: 'Date',
      timeSlotLabel: 'Time Slot',
      noSlotsOption: 'No slots available',
      slotBookedSuffix: ' (Booked)',
      slotPassedSuffix: ' (Passed)',
      durationLabel: 'Duration',
      durationOption: '{{minutes}} minutes',
      durationShort: '{{time}} ({{minutes}} min)',
      reasonLabel: 'Reason for Consultation',
      reasonPlaceholder: 'e.g., Review T4 deductions, RRSP room, or T2125 consulting expenses',
      submitButton: 'Request Appointment',
      submittingButton: 'Submitting Request…',
      upcomingTitle: 'Upcoming Appointments ({{count}})',
      emptyUpcomingTitle: 'No upcoming appointments',
      emptyUpcomingDescription:
        "Request a review session on the left whenever you'd like to speak with your tax administrator.",
      pastTitle: 'Past ({{count}})',
      adminNoteLabel: 'Administrator Note:',
      cancelAction: 'Cancel',
      cancelDialog: {
        title: 'Cancel Appointment?',
        description:
          'Are you sure you want to cancel your appointment on {{date}} at {{time}}?',
        confirmLabel: 'Cancel Appointment',
        cancelLabel: 'Keep Appointment',
      },
      errors: {
        dateRequired: 'Please select an appointment date.',
        noSlotsAvailable:
          'No available time slots remain for that date. Please pick another date.',
        slotBooked: 'That time slot is already booked. Please choose another available slot.',
        slotPassed:
          'That time slot has already passed. Please choose an upcoming time slot.',
        reasonTooShort:
          'Please provide a brief reason for your consultation (at least 5 characters).',
        submitFailed: 'Unable to submit appointment request.',
      },
    },
    toasts: {
      inquirySentTitle: 'Inquiry sent to your tax team',
      inquirySentEmailDesc: 'Your assigned tax administrator was notified by email.',
      inquirySentPortalDesc: 'Your assigned tax administrator can view and reply in the portal.',
      inquirySavedEmailWarning: 'Inquiry saved · Email notification not sent',
      demoInquiryTitle: 'Demo inquiry submitted',
      demoInquiryDesc: 'Switch to the Demo Tax Administrator view to reply to this inquiry.',
      appointmentRequestFailed: 'Could not request appointment.',
      appointmentRequestedTitle: 'Appointment request submitted',
      demoAppointmentRequestedTitle: 'Appointment requested (Demo Mode)',
      appointmentCancelFailedTitle: 'Failed to cancel appointment',
      appointmentCancelledTitle: 'Appointment cancelled',
    },
  },
} as const;

export const taxTeamFr = {
  taxTeamPage: {
    title: 'Mon équipe fiscale',
    sectionsLabel: 'Sections de Mon équipe fiscale',
    messages: 'Messages',
    appointments: 'Rendez-vous',
    taxAdvisorAssigned: 'Conseiller fiscal attribué',
    assigningAdvisor:
      'Aucun conseiller attribué pour le moment — nous vous en attribuons un et vous serez avisé dès que ce sera fait.',
    advisor: {
      role: 'Conseiller',
      online: 'En ligne',
      offline: 'Hors ligne',
      fallbackName: 'votre conseiller fiscal',
    },
    form: {
      title: 'Envoyer une nouvelle demande',
      lockedNotice:
        "L'envoi de nouvelles demandes sera déverrouillé dès qu'un conseiller fiscal vous sera attribué.",
      subjectLabel: 'Objet',
      subjectPlaceholder: 'ex. déduction des frais de bureau à domicile pour le T2125',
      messageLabel: 'Message',
      messagePlaceholder:
        'Décrivez votre question ou le contexte pour votre administrateur fiscal…',
      sinNotice:
        "Évitez d'inclure votre numéro d'assurance sociale (NAS) ou vos mots de passe bancaires dans vos demandes. Téléversez plutôt vos feuillets fiscaux dans Documents et IA.",
      submitButton: 'Envoyer la demande',
      submittingButton: 'Envoi en cours…',
      errors: {
        subjectRequired: 'Veuillez saisir un objet pour votre demande.',
        subjectTooLong: "L'objet doit contenir au maximum {{max}} caractères.",
        messageRequired:
          'Veuillez saisir votre question ou votre message pour votre équipe fiscale.',
        messageTooLong: 'Le message doit contenir au maximum {{max}} caractères.',
        submitFailed: "Impossible d'envoyer votre demande pour le moment. Veuillez réessayer.",
      },
    },
    inquiries: {
      title: 'Mes demandes ({{count}})',
      emptyTitle: 'Aucune demande pour le moment',
      emptyDescription:
        'Utilisez le formulaire à gauche chaque fois que vous avez une question pour votre administrateur fiscal. Toutes les réponses apparaîtront ici.',
      sentOn: 'Envoyée le {{date}}',
      adminReply: "Réponse de l'administrateur",
    },
    status: {
      open: 'Ouverte',
      answered: 'Répondue',
      closed: 'Fermée',
    },
    emailStatus: {
      sent: 'Courriel envoyé',
      failed: 'Échec du courriel',
      skipped: 'Courriel ignoré',
      not_configured: 'Dans le portail uniquement',
    },
    appointmentStatus: {
      Confirmed: 'Confirmé',
      Pending: 'En attente',
      Cancelled: 'Annulé',
      Rescheduled: 'Replanifié',
      Past: 'Passé',
    },
    appointmentsView: {
      confirmedBannerTitle: 'Votre consultation est confirmée.',
      confirmedBannerMessage:
        'Vous avez rendez-vous avec {{advisor}} le {{date}} à {{time}}.',
      formTitle: 'Demander un rendez-vous',
      assignedAdminLabel: 'Administrateur fiscal attribué :',
      lockedNotice:
        "La prise de rendez-vous sera déverrouillée dès qu'un conseiller fiscal vous sera attribué.",
      dateLabel: 'Date',
      timeSlotLabel: 'Plage horaire',
      noSlotsOption: 'Aucune plage disponible',
      slotBookedSuffix: ' (Réservé)',
      slotPassedSuffix: ' (Passé)',
      durationLabel: 'Durée',
      durationOption: '{{minutes}} minutes',
      durationShort: '{{time}} ({{minutes}} min)',
      reasonLabel: 'Motif de la consultation',
      reasonPlaceholder:
        'ex. révision des déductions T4, droits de cotisation REER ou frais de consultation T2125',
      submitButton: 'Demander un rendez-vous',
      submittingButton: 'Envoi de la demande…',
      upcomingTitle: 'Rendez-vous à venir ({{count}})',
      emptyUpcomingTitle: 'Aucun rendez-vous à venir',
      emptyUpcomingDescription:
        'Demandez une séance de révision à gauche chaque fois que vous souhaitez parler à votre administrateur fiscal.',
      pastTitle: 'Passés ({{count}})',
      adminNoteLabel: "Note de l'administrateur :",
      cancelAction: 'Annuler',
      cancelDialog: {
        title: 'Annuler le rendez-vous ?',
        description:
          'Voulez-vous vraiment annuler votre rendez-vous du {{date}} à {{time}} ?',
        confirmLabel: 'Annuler le rendez-vous',
        cancelLabel: 'Conserver',
      },
      errors: {
        dateRequired: 'Veuillez sélectionner une date de rendez-vous.',
        noSlotsAvailable:
          "Aucune plage horaire n'est disponible pour cette date. Veuillez en choisir une autre.",
        slotBooked:
          'Cette plage horaire est déjà réservée. Veuillez en choisir une autre.',
        slotPassed:
          'Cette plage horaire est déjà passée. Veuillez choisir une plage à venir.',
        reasonTooShort:
          'Veuillez indiquer brièvement le motif de votre consultation (au moins 5 caractères).',
        submitFailed: 'Impossible de soumettre la demande de rendez-vous.',
      },
    },
    toasts: {
      inquirySentTitle: 'Demande envoyée à votre équipe fiscale',
      inquirySentEmailDesc: 'Votre administrateur fiscal attribué a été avisé par courriel.',
      inquirySentPortalDesc:
        'Votre administrateur fiscal attribué peut la consulter et y répondre dans le portail.',
      inquirySavedEmailWarning: 'Demande enregistrée · Courriel de notification non envoyé',
      demoInquiryTitle: 'Demande démo envoyée',
      demoInquiryDesc:
        'Passez à la vue Administrateur fiscal démo pour répondre à cette demande.',
      appointmentRequestFailed: 'Impossible de demander le rendez-vous.',
      appointmentRequestedTitle: 'Demande de rendez-vous envoyée',
      demoAppointmentRequestedTitle: 'Rendez-vous demandé (Mode démo)',
      appointmentCancelFailedTitle: "Impossible d'annuler le rendez-vous",
      appointmentCancelledTitle: 'Rendez-vous annulé',
    },
  },
} as const;
