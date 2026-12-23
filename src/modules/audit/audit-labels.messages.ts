import { messages, render, type Message } from '@/common/i18n/sentence';
import type { Reader } from '@/common/i18n/reader';

/**
 * **The audit log in words** (P19.4-T3 AC-11; SA UI-016, SA case 9): every action the API records, read as a sentence
 * — *"Draf template disimpan"*, never `company_template.draft_saved` — and every collection a row names, read as the
 * kind of thing it is — *"Produk"*, never `products`. `/admin/audit` draws these; the row keeps its action and its
 * collection as written, because the log is append-only evidence and a label is only how it is read.
 *
 * **Every action recorded has a label.** `audit-labels.spec.ts` reads the backend's tree for the actions it writes and
 * fails on one this catalogue does not name, so a new action cannot reach the page as its code. An action whose label
 * names the KPM it read (`platform_read.kpm_analytics`: *"Analytics KPM 0417 dilihat"*) is a function of that KPM's
 * code, `null` when the row names none.
 */
type ActionEntry = Message | ((values: { kpm: string | null }) => Message);

const kpmOf = (kpm: string | null, en: string, id: string, enNone: string, idNone: string): Message => (kpm
  ? { en: en.replace('{kpm}', kpm), id: id.replace('{kpm}', kpm) }
  : { en: enNone, id: idNone });

const ACTIONS = {
  'account_link.created': { en: 'Login linked', id: 'Login ditautkan' },
  // P19.31-T1 AC-5 (ADR-0289 §5): *Hapus akun* — the account retired, its original address in *before*.
  'account.retired': { en: 'Account deleted (retired)', id: 'Akun dihapus' },
  'account.retire_undone': { en: 'Account deletion undone after a failure', id: 'Penghapusan akun dibatalkan karena gagal' },
  'account_link.removed': { en: 'Linked login removed', id: 'Tautan login dihapus' },
  'account_link.requested': { en: 'Login link requested', id: 'Tautan login diminta' },
  'account_link.switched': { en: 'Switched to a linked login', id: 'Beralih ke login tertaut' },
  'activation.graduated': { en: 'Activation completed', id: 'Aktivasi selesai' },
  'activation.item_ticked': { en: 'Activation step ticked', id: 'Langkah aktivasi dicentang' },
  'activation.item_unticked': { en: 'Activation step unticked', id: 'Centang langkah aktivasi dibatalkan' },
  'activation.note_saved': { en: 'Activation note saved', id: 'Catatan aktivasi disimpan' },
  'activation.start_date_corrected': { en: 'Activation start date corrected', id: 'Tanggal mulai aktivasi diperbaiki' },
  'activation_checklist.draft_saved': { en: 'Activation checklist draft saved', id: 'Draf checklist aktivasi disimpan' },
  'activation_checklist.published': { en: 'Activation checklist published', id: 'Checklist aktivasi diterbitkan' },
  // P19.33-T3 (ADR-0292 §4): a publish re-pinned the hires still inside their window, counted in `after.hires`.
  'activation_checklist.reached_open_hires': {
    en: 'Activation checklist change reached current hires', id: 'Perubahan checklist aktivasi diterapkan ke anggota baru',
  },
  'activity_binding.updated': { en: 'Activity binding changed', id: 'Pengikatan aktivitas diubah' },
  // P19.5-T3 (ADR-0215 §7): a KPM's MAPA or sub-group target, with its value before and after.
  'advanced_analytics.target_set': { en: 'Advanced analytics target set', id: 'Target Advanced analytics diatur' },
  // P19.17-T4 (ADR-0270 §4): an AB group's *Target Active Agent* and *Target Rekrut* for a month, before and after.
  'ab_group_target.set': { en: 'AB group target set', id: 'Target AB group diatur' },
  // P19.23-T6 AC-4 (ADR-0279): *Pengumuman*, sent from the platform console.
  'announcement.sent': { en: 'Announcement sent', id: 'Pengumuman dikirim' },
  // P19.40-T1 (ADR-0299 §1, §2): an *Agency Update* sent to the whole KPM, its title or PDF changed, and deleted.
  'agency_update.posted': { en: 'Agency Update sent', id: 'Agency Update dikirim' },
  'agency_update.changed': { en: 'Agency Update changed', id: 'Agency Update diubah' },
  'agency_update.deleted': { en: 'Agency Update deleted', id: 'Agency Update dihapus' },
  'activity_category.archived': { en: 'Activity section archived', id: 'Bagian aktivitas diarsipkan' },
  'activity_category.created': { en: 'Activity section added', id: 'Bagian aktivitas ditambahkan' },
  'activity_category.reordered': { en: 'Activity sections reordered', id: 'Urutan bagian aktivitas diubah' },
  'activity_category.restored': { en: 'Activity section restored', id: 'Bagian aktivitas dipulihkan' },
  'activity_category.updated': { en: 'Activity section changed', id: 'Bagian aktivitas diubah' },
  'activity_log.corrected': { en: 'Activity day corrected', id: 'Hari aktivitas diperbaiki' },
  // P19.34-T3 (ADR-0293 §6): a Calendar item or an event check-in added one to the day — *· dari Calendar*.
  'activity_log.counted_from_calendar': { en: 'Activity counted from Calendar', id: 'Aktivitas dihitung dari Calendar' },
  'activity_log.created': { en: 'Activity logged', id: 'Aktivitas dicatat' },
  'activity_log.read_raw': { en: 'A member’s data viewed', id: 'Data anggota dilihat' },
  'activity_log.replaced': { en: 'Activity day logged again', id: 'Hari aktivitas dicatat ulang' },
  'activity_type.archived': { en: 'Activity type archived', id: 'Jenis aktivitas diarsipkan' },
  'activity_type.created': { en: 'Activity type added', id: 'Jenis aktivitas ditambahkan' },
  'activity_type.reordered': { en: 'Activity types reordered', id: 'Urutan jenis aktivitas diubah' },
  'activity_type.restored': { en: 'Activity type restored', id: 'Jenis aktivitas dipulihkan' },
  'activity_type.updated': { en: 'Activity type changed', id: 'Jenis aktivitas diubah' },
  'billing.quote_sent': { en: 'Quote sent', id: 'Penawaran dikirim' },
  'calendar_entry.answered': { en: 'Calendar invitation answered', id: 'Undangan kalender dijawab' },
  'calendar_entry.block_placed': { en: 'Calendar block placed', id: 'Blok kalender dipasang' },
  'calendar_entry.created': { en: 'Calendar entry added', id: 'Entri kalender ditambahkan' },
  'calendar_entry.deleted': { en: 'Calendar entry deleted', id: 'Entri kalender dihapus' },
  'calendar_entry.updated': { en: 'Calendar entry changed', id: 'Entri kalender diubah' },
  'calendar_settings.updated': { en: 'Calendar settings changed', id: 'Pengaturan kalender diubah' },
  'campaign.chased': { en: 'Campaign chased', id: 'Campaign dikejar' },
  'campaign.created': { en: 'Campaign added', id: 'Campaign ditambahkan' },
  'campaign.unchased': { en: 'Campaign no longer chased', id: 'Campaign tidak lagi dikejar' },
  'campaign.updated': { en: 'Campaign changed', id: 'Campaign diubah' },
  'campaign_standing.finalised': { en: 'Campaign result fixed', id: 'Hasil campaign ditetapkan' },
  'campaign_standing.overridden': { en: 'Campaign result overridden', id: 'Hasil campaign ditimpa' },
  'campaign_standing.override_cleared': { en: 'Campaign override cleared', id: 'Penimpaan hasil campaign dihapus' },
  'capability.added': { en: 'Capability added', id: 'Kapabilitas ditambahkan' },
  'capability.renamed': { en: 'Capability renamed', id: 'Nama kapabilitas diubah' },
  'capability.reordered': { en: 'Capabilities reordered', id: 'Urutan kapabilitas diubah' },
  'coaching_session.action_item_done': { en: 'Coaching action item done', id: 'Tindakan coaching selesai' },
  'coaching_session.exported': { en: 'Coaching session printed', id: 'Sesi coaching dicetak' },
  'coaching_session.finalized': { en: 'Coaching session finalized', id: 'Sesi coaching difinalkan' },
  'coaching_session.logged': { en: 'Coaching session logged', id: 'Sesi coaching dicatat' },
  'coaching_session.reopened': { en: 'Coaching session reopened', id: 'Sesi coaching dibuka kembali' },
  'company.created': { en: 'Company created', id: 'Perusahaan dibuat' },
  'company.updated': { en: 'Company changed', id: 'Perusahaan diubah' },
  // P19.23-T4 AC-1 (ADR-0278 §3): *Perusahaan baru*, a company set up from a copy of another's template.
  'company.set_up': { en: 'Company set up from a copy', id: 'Perusahaan disiapkan dari salinan' },
  'company_template.applied': { en: 'Template applied to KPMs', id: 'Template diterapkan ke KPM' },
  'company_template.draft_saved': { en: 'Template draft saved', id: 'Draf template disimpan' },
  'company_template.material_saved': { en: 'Template material saved', id: 'Materi template disimpan' },
  'company_template.material_upload_requested': {
    en: 'Template material upload started', id: 'Unggahan materi template dimulai',
  },
  'company_template.material_uploaded': { en: 'Template material uploaded', id: 'Materi template diunggah' },
  'company_template.published': { en: 'Template published', id: 'Template diterbitkan' },
  // P19.23-T4 (ADR-0278 §5): *Terbitkan ke KPM*, the changes chosen published to the KPMs chosen.
  'company_template.published_to_kpms': { en: 'Template published to KPMs', id: 'Template diterbitkan ke KPM' },
  'event.archived': { en: 'Event archived', id: 'Event diarsipkan' },
  'event.attendance_claimed': { en: 'Attendance claimed', id: 'Kehadiran diklaim' },
  'event.attendance_cleared': { en: 'Attendance cleared', id: 'Kehadiran dikosongkan' },
  'event.attendance_confirmed': { en: 'Attendance confirmed', id: 'Kehadiran dikonfirmasi' },
  'event.attendance_marked_absent': { en: 'Marked absent', id: 'Ditandai tidak hadir' },
  // P19.34-T2 (ADR-0293): *Check-in* by the event's QR code, or by hand from the roll call (`after.method`).
  'event.checked_in': { en: 'Checked in to an event', id: 'Check-in event' },
  'event.created': { en: 'Event added', id: 'Event ditambahkan' },
  'event.feedback_submitted': { en: 'Event feedback sent', id: 'Masukan event dikirim' },
  'event.restored': { en: 'Event restored', id: 'Event dipulihkan' },
  'event.rsvp': { en: 'Event RSVP', id: 'RSVP event' },
  'event.rsvp_cancelled': { en: 'Event RSVP cancelled', id: 'RSVP event dibatalkan' },
  'event.rsvp_withdrawn': { en: 'Event RSVP withdrawn', id: 'RSVP event ditarik' },
  'event.updated': { en: 'Event changed', id: 'Event diubah' },
  'event_type.created': { en: 'Event type added', id: 'Jenis event ditambahkan' },
  'event_type.updated': { en: 'Event type changed', id: 'Jenis event diubah' },
  'goal.created': { en: 'Goal set', id: 'Target ditetapkan' },
  'goal.estimate_cleared': { en: 'Production estimate cleared', id: 'Perkiraan produksi dihapus' },
  'goal.estimate_set': { en: 'Production estimate set', id: 'Perkiraan produksi diisi' },
  'goal.month_ape_cleared': { en: 'Month’s APE back to the upload', id: 'APE bulan dikembalikan ke data unggahan' },
  'goal.month_ape_set': { en: 'Month’s APE changed manually', id: 'APE bulan diubah manual' },
  'goal.updated': { en: 'Goal changed', id: 'Target diubah' },
  'group.archived': { en: 'Group archived', id: 'Grup diarsipkan' },
  'group.created': { en: 'Group created', id: 'Grup dibuat' },
  'group.updated': { en: 'Group changed', id: 'Grup diubah' },
  'impersonation.ended': { en: 'View-as session ended', id: 'Sesi lihat sebagai diakhiri' },
  'impersonation.started': { en: 'View-as session started', id: 'Sesi lihat sebagai dimulai' },
  // P19.23-T2 AC-7 (ADR-0277): *Lihat sebagai*'s new window took up its session.
  'impersonation.window_opened': { en: 'View-as window opened', id: 'Jendela lihat sebagai dibuka' },
  'kpm.active': { en: 'KPM reactivated', id: 'KPM diaktifkan kembali' },
  // P19.6-T1 AC-15 (ADR-0218 §13): *Tampilan KPM* saved, and *Kembalikan ke default*.
  'kpm_branding.updated': { en: 'KPM branding changed', id: 'Tampilan KPM diubah' },
  'kpm_branding.reset': { en: 'KPM branding reset to default', id: 'Tampilan KPM dikembalikan ke default' },
  'kpm.archived': { en: 'KPM archived', id: 'KPM diarsipkan' },
  'kpm.company_moved': { en: 'KPM moved to another company', id: 'KPM dipindahkan ke perusahaan lain' },
  'kpm.created': { en: 'KPM created', id: 'KPM dibuat' },
  'kpm.deleted': { en: 'KPM deleted', id: 'KPM dihapus' },
  'kpm.discarded': { en: 'Half-made KPM undone', id: 'KPM yang belum jadi dibatalkan' },
  'kpm.identity_updated': { en: 'Branch info changed', id: 'Info cabang diubah' },
  // P19.27 (ADR-0285): a KPM has one or more owners — one added (*Tambah owner*, a new KPM's first, a claim) or removed.
  // `kpm.owner_assigned` and `kpm.owner_transferred` stay for the rows written before.
  'kpm.owner_added': { en: 'Owner added', id: 'Owner ditambahkan' },
  'kpm.owner_removed': { en: 'Owner removed', id: 'Owner dihapus' },
  'kpm.owner_assigned': { en: 'Owner set', id: 'Owner ditetapkan' },
  'kpm.owner_invited': { en: 'Owner invited', id: 'Owner diundang' },
  // P19.24 (ADR-0280 §6): *Laporan KPM* — made (*Unduh PDF*), a *Kirim ke owner* link made, and that link opened.
  'kpm_report.built': { en: 'KPM report made', id: 'Laporan KPM dibuat' },
  'kpm_report.link_made': { en: 'KPM report link made for the owner', id: 'Tautan laporan KPM dibuat untuk owner' },
  'kpm_report.link_opened': { en: 'KPM report link opened', id: 'Tautan laporan KPM dibuka' },
  'kpm.owner_transferred': { en: 'Owner changed', id: 'Owner diganti' },
  'kpm.pending_owner_set': { en: 'Owner named, not yet invited', id: 'Owner dicatat, belum diundang' },
  'kpm.subscription_updated': { en: 'Subscription changed', id: 'Langganan diubah' },
  'kpm.suspended': { en: 'KPM suspended', id: 'KPM ditangguhkan' },
  'kpm_admin.granted': { en: 'KPM Admin granted', id: 'Akses Admin KPM diberikan' },
  'kpm_admin.revoked': { en: 'KPM Admin removed', id: 'Akses Admin KPM dicabut' },
  // P19.32-T3 (ADR-0291 §4): a staff admin invited by email — invited, sent again, cancelled, and the account made.
  'kpm_staff.accepted': { en: 'Staff admin invitation accepted', id: 'Undangan staf diterima' },
  'kpm_staff.invitation_cancelled': { en: 'Staff admin invitation cancelled', id: 'Undangan staf dibatalkan' },
  'kpm_staff.invitation_resent': { en: 'Staff admin invitation sent again', id: 'Undangan staf dikirim ulang' },
  'kpm_staff.invited': { en: 'Staff admin invited by email', id: 'Staf diundang via email' },
  'kpm_overview.recruit_target_set': { en: 'Recruitment target set', id: 'Target rekrutmen ditetapkan' },
  'kpm_product.activation_set': { en: 'Product switched on or off', id: 'Produk diaktifkan atau dinonaktifkan' },
  'kpm_product.document_reset': { en: 'Product document reset', id: 'Dokumen produk dikembalikan' },
  'kpm_product.document_set': { en: 'Product document attached', id: 'Dokumen produk dilampirkan' },
  'kpm_product.objections_split': { en: 'Objections split into cards', id: 'Keberatan dipecah menjadi kartu' },
  'kpm_product.override_reset': { en: 'Product text reset', id: 'Teks produk dikembalikan' },
  'kpm_product.override_saved': { en: 'Product text changed for the KPM', id: 'Teks produk diubah untuk KPM' },
  'kpm_registration.created': { en: 'KPM registration started', id: 'Pendaftaran KPM dimulai' },
  'kpm_request.approval_failed': { en: 'KPM request approval failed', id: 'Persetujuan permintaan KPM gagal' },
  'kpm_request.approved': { en: 'KPM request approved', id: 'Permintaan KPM disetujui' },
  'kpm_request.created': { en: 'KPM requested', id: 'KPM diminta' },
  'kpm_request.declined': { en: 'KPM request declined', id: 'Permintaan KPM ditolak' },
  'kpm_request.deleted': { en: 'KPM request deleted', id: 'Permintaan KPM dihapus' },
  'kpm_setup.page_reviewed': { en: 'Setup step reviewed', id: 'Langkah penyiapan ditinjau' },
  'lead.client_answers_set': { en: 'Client answers saved on the lead', id: 'Jawaban klien disimpan di lead' },
  'lead.closed': { en: 'Lead closed', id: 'Lead ditutup' },
  'lead.created': { en: 'Lead added', id: 'Lead ditambahkan' },
  'lead.deleted': { en: 'Lead deleted', id: 'Lead dihapus' },
  'lead.next_action_done': { en: 'Lead next action done', id: 'Tindakan berikutnya lead selesai' },
  'lead.next_action_undone': { en: 'Lead next action undone', id: 'Tindakan berikutnya lead dibatalkan' },
  'lead.recruit_linked': { en: 'Recruit lead linked to a member', id: 'Lead rekrut ditautkan ke anggota' },
  'lead.reopened': { en: 'Lead reopened', id: 'Lead dibuka kembali' },
  'lead.reordered': { en: 'Leads reordered', id: 'Urutan lead diubah' },
  'lead.status_changed': { en: 'Lead status changed', id: 'Status lead diubah' },
  'lead.updated': { en: 'Lead changed', id: 'Lead diubah' },
  'lead_status.archived': { en: 'Lead status archived', id: 'Status lead diarsipkan' },
  'lead_status.created': { en: 'Lead status added', id: 'Status lead ditambahkan' },
  'lead_status.late_stage_changed': { en: 'Late stage changed', id: 'Tahap akhir diubah' },
  'lead_status.renamed': { en: 'Lead status renamed', id: 'Nama status lead diubah' },
  'lead_status.reordered': { en: 'Lead statuses reordered', id: 'Urutan status lead diubah' },
  'lead_status.restored': { en: 'Lead status restored', id: 'Status lead dipulihkan' },
  'lead_status.terminal_changed': { en: 'Closing status changed', id: 'Status penutup diubah' },
  'leader_code.redeemed': { en: 'Leader code used', id: 'Kode leader dipakai' },
  'leader_limit_request.approved': { en: 'Leader limit request approved', id: 'Permintaan batas leader disetujui' },
  'leader_limit_request.cancelled': { en: 'Leader limit request cancelled', id: 'Permintaan batas leader dibatalkan' },
  'leader_limit_request.created': { en: 'Leader limit requested', id: 'Batas leader diminta' },
  'leader_limit_request.declined': { en: 'Leader limit request declined', id: 'Permintaan batas leader ditolak' },
  'leader_meeting.action_item_added': { en: 'Forum action item added', id: 'Tindakan forum ditambahkan' },
  'leader_meeting.action_item_removed': { en: 'Forum action item removed', id: 'Tindakan forum dihapus' },
  'leader_meeting.action_item_saved': { en: 'Forum action item saved', id: 'Tindakan forum disimpan' },
  'leader_meeting.action_items_reordered': { en: 'Forum action items reordered', id: 'Urutan tindakan forum diubah' },
  'leader_meeting.agenda_item_added': { en: 'Agenda item added', id: 'Butir agenda ditambahkan' },
  'leader_meeting.agenda_item_removed': { en: 'Agenda item removed', id: 'Butir agenda dihapus' },
  'leader_meeting.agenda_item_saved': { en: 'Agenda item saved', id: 'Butir agenda disimpan' },
  'leader_meeting.created': { en: 'Forum meeting added', id: 'Pertemuan forum ditambahkan' },
  'leader_meeting.deleted': { en: 'Forum meeting deleted', id: 'Pertemuan forum dihapus' },
  'leader_meeting.frozen': { en: 'Forum meeting closed', id: 'Pertemuan forum ditutup' },
  'leader_meeting.monthly_target_saved': { en: 'Forum monthly target saved', id: 'Target bulanan forum disimpan' },
  'leader_meeting.rescheduled': { en: 'Forum meeting rescheduled', id: 'Jadwal pertemuan forum diubah' },
  // P19.22-T8 (ADR-0276; migration `0076`): a forum's agenda and action items carried into the one-agenda shape.
  'leader_meeting.reshaped': { en: 'Forum meeting reshaped to one agenda', id: 'Pertemuan forum disusun ulang menjadi satu agenda' },
  'leader_meeting_share_link.created': { en: 'Forum share link made', id: 'Tautan berbagi forum dibuat' },
  'leader_meeting_share_link.opened': { en: 'Forum share link opened', id: 'Tautan berbagi forum dibuka' },
  'leader_meeting_share_link.revoked': { en: 'Forum share link revoked', id: 'Tautan berbagi forum dicabut' },
  'leader_note.read': { en: 'Leader note read', id: 'Catatan leader dibaca' },
  'leader_note.saved': { en: 'Leader note saved', id: 'Catatan leader disimpan' },
  'leader_request.approved': { en: 'Leader request approved', id: 'Permintaan leader disetujui' },
  'leader_request.created': { en: 'Leader requested', id: 'Leader diminta' },
  'leader_request.declined': { en: 'Leader request declined', id: 'Permintaan leader ditolak' },
  'member.personal_completed': { en: 'Member’s details completed', id: 'Data anggota dilengkapi' },
  // P19.20-T2 (ADR-0273 §3): any field of the member sheet, before and after.
  'member.details_edited': { en: 'Member’s details changed', id: 'Data anggota diubah' },
  'member.phone_updated': { en: 'WhatsApp number changed', id: 'No. WhatsApp diubah' },
  // P19.12-T4 (ADR-0247 §2): somebody moved to another leader at once, with everybody under them.
  'member.leader_changed': { en: 'Member’s leader changed', id: 'Leader anggota diganti' },
  'member.removed': { en: 'Member removed', id: 'Anggota dikeluarkan' },
  // P19.30-T1 (ADR-0288 §3): the *Akun & password* PDF — its count and memberships, never a password.
  'member.temporary_passwords_issued': { en: 'Temporary passwords issued (Akun & password PDF)', id: 'Password sementara dibuat (PDF akun & password)' },
  'member.role_changed': { en: 'Member’s role changed', id: 'Peran anggota diubah' },
  'member.joined_as_changed': { en: 'Member’s kind changed (new hire / existing agent)', id: 'Jenis anggota diubah (rekrutan baru / agen lama)' },
  'member.tagged': { en: 'Member tagged', id: 'Anggota ditandai' },
  'member.tagged_by_leader': { en: 'Member added to a unit', id: 'Anggota ditambahkan ke unit' },
  // P19.28-T1 AC-2 (ADR-0286 §3): *Masukkan* — an account with no KPM placed in one, a new KPM included; or moved from
  // the KPM they waited in (`before.kpmId`).
  'member.placed': { en: 'Member placed in a KPM', id: 'Anggota dimasukkan ke KPM' },
  'member_invite.accepted': { en: 'Invitation accepted', id: 'Undangan diterima' },
  'member_invite.cancelled': { en: 'Invitation cancelled', id: 'Undangan dibatalkan' },
  'member_invite.created': { en: 'Member invited', id: 'Anggota diundang' },
  'member_invite.resent': { en: 'Invitation sent again', id: 'Undangan dikirim ulang' },
  'new_hire.marked_left': { en: 'New hire marked as left', id: 'Anggota baru ditandai keluar' },
  'notification.marked_all_read': { en: 'All notifications read', id: 'Semua notifikasi dibaca' },
  'notification.marked_read': { en: 'Notification read', id: 'Notifikasi dibaca' },
  'notification.marked_unread': { en: 'Notification marked unread', id: 'Notifikasi ditandai belum dibaca' },
  'org_level.archived': { en: 'Role archived', id: 'Peran diarsipkan' },
  'org_level.created': { en: 'Role added', id: 'Peran ditambahkan' },
  'org_level.deleted': { en: 'Role deleted', id: 'Peran dihapus' },
  'org_level.updated': { en: 'Role changed', id: 'Peran diubah' },
  // P19.15-T4 (ADR-0260 §4): *Kelola data produk* given for ticked insurers, its companies changed, and removed.
  'product_data_grant.granted': { en: 'Product data access given', id: 'Kelola data produk diberikan' },
  'product_data_grant.changed': { en: 'Product data access insurers changed', id: 'Perusahaan Kelola data produk diubah' },
  'product_data_grant.revoked': { en: 'Product data access removed', id: 'Kelola data produk dicabut' },
  // P19.15-T1 (ADR-0258): a premium table version's life, and *Isian*'s changes to a product's proposal setup.
  'rate_table.uploaded': { en: 'Premium table uploaded', id: 'Tabel premi diunggah' },
  'rate_table.updated': { en: 'Premium table draft changed', id: 'Draf tabel premi diubah' },
  'rate_table.tested': { en: 'Premium table tested with 3 profiles', id: 'Tabel premi diuji 3 contoh' },
  'rate_table.activated': { en: 'Premium table activated', id: 'Tabel premi diaktifkan' },
  'rate_table.turned_off': { en: 'Premium table turned off', id: 'Tabel premi dimatikan' },
  'rate_table.deleted': { en: 'Premium table deleted', id: 'Tabel premi dihapus' },
  'product_rules.updated': { en: 'Product proposal setup changed', id: 'Isian proposal produk diubah' },
  // P19.37 (ADR-0296): the product page — *Aktif*, *Ilustrasi & manfaat*, *Laporan agen*.
  'product_offer.changed': { en: 'Product switched on or off (Aktif)', id: 'Produk dinyalakan atau dimatikan (Aktif)' },
  'product_material.benefits': { en: 'Product benefits changed', id: 'Manfaat produk diubah' },
  'product_material.illustration': { en: 'Benefit illustration uploaded', id: 'Ilustrasi manfaat diunggah' },
  'premium_report.created': { en: 'Wrong premium reported', id: 'Premi tidak sesuai dilaporkan' },
  'premium_report.resolved': { en: 'Agent report answered', id: 'Laporan agen ditanggapi' },
  // P19.15-T2, T3 (ADR-0259): *Unggah file*'s upload, a question answered, a card applied or rejected; an illustration's life.
  'intake.uploaded': { en: 'Files uploaded for reading', id: 'File diunggah untuk dibaca' },
  'intake.answered': { en: 'Upload question answered', id: 'Pertanyaan unggahan dijawab' },
  'intake.applied': { en: 'Upload card applied', id: 'Kartu unggahan diterapkan' },
  'intake.rejected': { en: 'Upload card rejected', id: 'Kartu unggahan ditolak' },
  'illustration.uploaded': { en: 'Illustration uploaded', id: 'Ilustrasi diunggah' },
  'illustration.edited': { en: 'Illustration blocks edited', id: 'Bagian ilustrasi diubah' },
  'illustration.published': { en: 'Illustration published to the PDF', id: 'Ilustrasi diterbitkan ke PDF' },
  // P19.12-T2 (ADR-0245 §1): *All members* › *Akun terdaftar*, each read.
  'platform_read.accounts': { en: 'Account list viewed', id: 'Daftar akun dilihat' },
  'platform_read.company_kpms': { en: 'Company’s KPMs & data viewed', id: 'KPM & data perusahaan dilihat' },
  'platform_read.kpm_analytics': ({ kpm }) => kpmOf(
    kpm, 'KPM {kpm} analytics viewed', 'Analytics KPM {kpm} dilihat', 'KPM analytics viewed', 'Analytics KPM dilihat',
  ),
  // P19.5-T3 (ADR-0215 §9): *Lihat sebagai KPM*'s *Advanced analytics* tab, each visit.
  'platform_read.kpm_advanced_analytics': ({ kpm }) => kpmOf(
    kpm, 'KPM {kpm} Advanced analytics viewed', 'Advanced analytics KPM {kpm} dilihat',
    'KPM Advanced analytics viewed', 'Advanced analytics KPM dilihat',
  ),
  'platform_read.kpm_comparison': { en: 'KPM comparison viewed', id: 'Perbandingan KPM dilihat' },
  'platform_read.kpm_data': ({ kpm }) => kpmOf(
    kpm, 'KPM {kpm} monthly data viewed', 'Data bulanan KPM {kpm} dilihat',
    'KPM monthly data viewed', 'Data bulanan KPM dilihat',
  ),
  'platform_read.members': { en: 'Member list viewed', id: 'Daftar anggota dilihat' },
  // P19.28-T1 AC-5 (ADR-0286 §5): Anggota's *Menunggu*, each read.
  'platform_read.members_waiting': { en: 'Waiting list viewed', id: 'Daftar menunggu dilihat' },
  // P19.23-T3 (ADR-0277): *Anggota*'s detail — a member's phone and email — each read.
  'platform_read.member_detail': { en: 'Member details viewed', id: 'Detail anggota dilihat' },
  // P19.23-T6 AC-3 (ADR-0279): *Pengaturan platform* saved.
  'platform_settings.updated': { en: 'Platform settings changed', id: 'Pengaturan platform diubah' },
  // P19.39 (ADR-0298 §4): the Financial Needs Analysis' patokan saved.
  'platform_settings.fna_patokan_updated': {
    en: 'Financial Needs Analysis rules of thumb changed', id: 'Patokan Financial Needs Analysis diubah',
  },
  'platform_template.draft_saved': { en: 'Template draft saved', id: 'Draf template disimpan' },
  'platform_template.published': { en: 'Template published', id: 'Template diterbitkan' },
  'product.created': { en: 'Product added', id: 'Produk ditambahkan' },
  'product.deleted': { en: 'Product deleted', id: 'Produk dihapus' },
  // P19.23-T4 (ADR-0278 §4): a product's draft, and its release to KPMs by *Terbitkan ke KPM*.
  'product.draft_created': { en: 'Product added as a draft', id: 'Produk ditambahkan sebagai draf' },
  'product.draft_discarded': { en: 'Product draft discarded', id: 'Draf produk dibuang' },
  'product.draft_saved': { en: 'Product draft saved', id: 'Draf produk disimpan' },
  'product.released': { en: 'Product published to KPMs', id: 'Produk diterbitkan ke KPM' },
  'product.objections_split': { en: 'Objections split into cards', id: 'Keberatan dipecah menjadi kartu' },
  'product.reordered': { en: 'Products reordered', id: 'Urutan produk diubah' },
  'product.updated': { en: 'Product changed', id: 'Produk diubah' },
  'production.held_rows_moved': { en: 'Held upload rows moved to a member', id: 'Baris unggahan yang ditahan dipindah ke anggota' },
  // P19.7-T2, T3 (ADR-0221 §12, ADR-0222 §1): an agent's own proposal. Ids and counts only — never a name or a premium.
  // P19.39 (ADR-0298 §5, §6): a Financial Needs Analysis saved on a lead, and its PDF made.
  'fna.saved': { en: 'Financial Needs Analysis saved on a lead', id: 'Financial Needs Analysis disimpan di lead' },
  'fna.pdf_built': { en: 'Financial Needs Analysis PDF made', id: 'PDF Financial Needs Analysis dibuat' },
  'proposal.created': { en: 'Proposal started', id: 'Proposal dibuat' },
  'proposal.deleted': { en: 'Proposal deleted', id: 'Proposal dihapus' },
  'proposal.done': { en: 'Proposal finished', id: 'Proposal selesai' },
  'proposal.pdf_built': { en: 'Proposal PDF made', id: 'PDF proposal dibuat' },
  // P19.38-T3 (ADR-0297 §7): *Kirim*, and its short link opened by the client.
  'proposal.sent': { en: 'Proposal sent', id: 'Proposal dikirim' },
  'proposal.link_opened': { en: 'Proposal link opened', id: 'Link proposal dibuka' },
  'proposal.updated': { en: 'Proposal changed', id: 'Proposal diubah' },
  'ratio.archived': { en: 'Ratio archived', id: 'Rasio diarsipkan' },
  'ratio.created': { en: 'Ratio added', id: 'Rasio ditambahkan' },
  'ratio.restored': { en: 'Ratio restored', id: 'Rasio dipulihkan' },
  'ratio.updated': { en: 'Ratio changed', id: 'Rasio diubah' },
  'recruitment_pitch.attached': { en: 'Recruitment material attached', id: 'Materi rekrutmen dilampirkan' },
  'recruitment_pitch.linked': { en: 'Recruitment material set to a link', id: 'Materi rekrutmen diganti dengan link' },
  'recruitment_pitch.ticked': { en: 'Recruitment material ticked', id: 'Materi rekrutmen dicentang' },
  'recruitment_pitch.unticked': { en: 'Recruitment material unticked', id: 'Centang materi rekrutmen dibatalkan' },
  'recruitment_playbook.saved': { en: 'Recruitment playbook saved', id: 'Panduan rekrutmen disimpan' },
  'roster.import_undone': { en: 'Member import undone', id: 'Impor anggota dibatalkan' },
  'roster.imported': { en: 'Members imported', id: 'Anggota diimpor' },
  'roster.invited': { en: 'Imported members invited', id: 'Anggota yang diimpor diundang' },
  'roster.member_updated': { en: 'Member updated by an import', id: 'Anggota diperbarui lewat impor' },
  'sales_script.approved': { en: 'Sales script approved', id: 'Naskah penjualan disetujui' },
  'sales_script.rejected': { en: 'Sales script returned', id: 'Naskah penjualan dikembalikan' },
  // P19.23-T6 AC-2 (ADR-0279): *Tim Super Admin* — somebody made one, or the role taken away.
  'super_admin.granted': { en: 'Super Admin added', id: 'Super Admin ditambahkan' },
  'super_admin.revoked': { en: 'Super Admin removed', id: 'Super Admin dicabut' },
  // P19.5-T4 (ADR-0216 §3): a KPM's survey runs. An answer is never recorded.
  'survey_run.cancelled': { en: 'Survey cancelled', id: 'Survei dibatalkan' },
  'survey_run.created': { en: 'Survey started', id: 'Survei dimulai' },
  'survey_run.updated': { en: 'Survey changed', id: 'Survei diubah' },
  'template.archived': { en: 'Template archived', id: 'Template diarsipkan' },
  'template.created': { en: 'Template created', id: 'Template dibuat' },
  'template.default_changed': { en: 'Default template changed', id: 'Template default diganti' },
  'template.renamed': { en: 'Template renamed', id: 'Nama template diubah' },
  'tenant_config.published': { en: 'KPM settings published', id: 'Pengaturan KPM diterbitkan' },
  // P19.6-T4 (ADR-0220 §4; UI-161): *Sinkron dari template* — the template's names taken, by the KPM's own choice.
  'training.template_synced': {
    en: 'Names synced from the template', id: 'Nama disinkronkan dari template',
  },
  'training_category.archived': { en: 'Training category archived', id: 'Kategori training diarsipkan' },
  'training_category.created': { en: 'Training category added', id: 'Kategori training ditambahkan' },
  'training_category.restored': { en: 'Training category restored', id: 'Kategori training dipulihkan' },
  'training_category.updated': { en: 'Training category changed', id: 'Kategori training diubah' },
  'training_module.archived': { en: 'Training module archived', id: 'Modul training diarsipkan' },
  'training_module.content_reset': { en: 'Module material reverted', id: 'Materi modul dikembalikan' },
  'training_module.content_saved': { en: 'Module material saved', id: 'Materi modul disimpan' },
  'training_module.created': { en: 'Training module added', id: 'Modul training ditambahkan' },
  'training_module.restored': { en: 'Training module restored', id: 'Modul training dipulihkan' },
  'training_module.updated': { en: 'Training module changed', id: 'Modul training diubah' },
  'training_progress.status_changed': { en: 'Training progress changed', id: 'Progres training diubah' },
  'training_skill.archived': { en: 'Training skill archived', id: 'Skill training diarsipkan' },
  'training_skill.created': { en: 'Training skill added', id: 'Skill training ditambahkan' },
  'training_skill.restored': { en: 'Training skill restored', id: 'Skill training dipulihkan' },
  'training_skill.updated': { en: 'Training skill changed', id: 'Skill training diubah' },
  'transfer_request.approved': { en: 'Transfer approved', id: 'Perpindahan disetujui' },
  // P19.12-T4 (ADR-0247 §3): withdrawn by whoever asked, or closed because the person was moved directly.
  'transfer_request.cancelled': { en: 'Transfer request cancelled', id: 'Permintaan perpindahan dibatalkan' },
  'transfer_request.created': { en: 'Transfer requested', id: 'Perpindahan diminta' },
  'transfer_request.declined': { en: 'Transfer declined', id: 'Perpindahan ditolak' },
  'upload.cell_corrected': { en: 'Uploaded figure corrected', id: 'Angka unggahan diperbaiki' },
  'upload.cell_restored': { en: 'Corrected figure put back to the file’s', id: 'Angka koreksi dikembalikan ke angka dari file' },
  'upload.commit': { en: 'Monthly data uploaded', id: 'Data bulanan diunggah' },
  'upload.month_locked': { en: 'Month locked', id: 'Bulan dikunci' },
  'upload.month_reopened': { en: 'Month reopened', id: 'Bulan dibuka kembali' },
  'upload.revert': { en: 'Upload undone', id: 'Unggahan dibatalkan' },
  'user.email_change_requested': { en: 'Email change requested', id: 'Perubahan email diminta' },
  'user.email_changed': { en: 'Email changed', id: 'Email diubah' },
  // P19.23-T3 (ADR-0267 §1; ADR-0277): *Anggota*'s *Akun tes* switch.
  'user.test_account_set': { en: 'Test account flag changed', id: 'Tanda akun tes diubah' },
  // P19.28-T1 AC-1, AC-4 (ADR-0286 §2): *Tambah user*'s invitation — made (a new KPM with it, when `after.newKpm`), sent
  // again, cancelled, accepted.
  'user_invitation.accepted': { en: 'Invitation accepted', id: 'Undangan diterima' },
  'user_invitation.cancelled': { en: 'Invitation cancelled', id: 'Undangan dibatalkan' },
  'user_invitation.created': { en: 'Person added and invited', id: 'Pengguna ditambahkan & diundang' },
  'user_invitation.resent': { en: 'Invitation sent again', id: 'Undangan dikirim ulang' },
} as const satisfies Record<string, ActionEntry>;

/** The kind of thing each collection a row names holds, as the page writes it before the thing's name. */
const TARGETS = {
  accountLinks: { en: 'Linked login', id: 'Login tertaut' },
  activationProgress: { en: 'Activation', id: 'Aktivasi' },
  activationTemplates: { en: 'Activation checklist', id: 'Checklist aktivasi' },
  activityBindings: { en: 'Activity binding', id: 'Pengikatan aktivitas' },
  activityCategories: { en: 'Activity section', id: 'Bagian aktivitas' },
  activityLogs: { en: 'Activity log', id: 'Catatan aktivitas' },
  activityTypes: { en: 'Activity type', id: 'Jenis aktivitas' },
  assets: { en: 'File', id: 'Berkas' },
  calendarEvents: { en: 'Calendar entry', id: 'Entri kalender' },
  calendarSettings: { en: 'Calendar settings', id: 'Pengaturan kalender' },
  campaignChases: { en: 'Campaign chase', id: 'Pengejaran campaign' },
  campaignStandings: { en: 'Campaign result', id: 'Hasil campaign' },
  campaigns: { en: 'Campaign', id: 'Campaign KPM' },
  capabilityCatalogs: { en: 'Capability mapping', id: 'Pemetaan kapabilitas' },
  coachingSessions: { en: 'Coaching session', id: 'Sesi coaching' },
  companies: { en: 'Company', id: 'Perusahaan' },
  companyOrgLevels: { en: 'Role', id: 'Peran' },
  companyTemplates: { en: 'Template section', id: 'Bagian template' },
  configSnapshots: { en: 'Published settings', id: 'Pengaturan terbit' },
  dataUploadBatches: { en: 'Monthly data', id: 'Data bulanan' },
  eventFeedback: { en: 'Event feedback', id: 'Masukan event' },
  eventRsvps: { en: 'Event attendance', id: 'Kehadiran event' },
  events: { en: 'Event', id: 'Acara' },
  eventTypes: { en: 'Event type', id: 'Jenis event' },
  goals: { en: 'Goal', id: 'Target' },
  groups: { en: 'Group', id: 'Grup' },
  joinRequests: { en: 'Join request', id: 'Permintaan bergabung' },
  kpmProductConfigs: { en: 'KPM product', id: 'Produk KPM' },
  kpmRecruitTargets: { en: 'Recruitment target', id: 'Target rekrutmen' },
  // P19.17-T4 (ADR-0270 §4): an AB group's monthly targets.
  abGroupTargets: { en: 'AB group target', id: 'Target AB group' },
  kpmRecruitmentPitchDocuments: { en: 'Recruitment material', id: 'Materi rekrutmen' },
  kpmRequests: { en: 'KPM request', id: 'Permintaan KPM' },
  kpms: { en: 'Office', id: 'Kantor' },
  kpmSetupMarks: { en: 'KPM setup', id: 'Penyiapan KPM' },
  leaderLimitRequests: { en: 'Leader limit request', id: 'Permintaan batas leader' },
  leaderMeetings: { en: 'Forum meeting', id: 'Pertemuan forum' },
  leaderMeetingShareLinks: { en: 'Forum share link', id: 'Tautan berbagi forum' },
  leaderNotes: { en: 'Leader note', id: 'Catatan leader' },
  leads: { en: 'Lead', id: 'Prospek' },
  leadStatuses: { en: 'Lead status', id: 'Status lead' },
  memberInvites: { en: 'Invitation', id: 'Undangan' },
  memberships: { en: 'Member', id: 'Anggota' },
  monthlyAgentData: { en: 'Monthly data', id: 'Data bulanan' },
  notifications: { en: 'Notification', id: 'Notifikasi' },
  platformTemplates: { en: 'Template section', id: 'Bagian template' },
  productionMonths: { en: 'Data month', id: 'Bulan data' },
  surveyRuns: { en: 'Survey', id: 'Survei' },
  products: { en: 'Product', id: 'Produk' },
  // P19.15-T4 (ADR-0260): one person's *Kelola data produk*.
  productDataGrants: { en: 'Product data access', id: 'Akses Kelola data produk' },
  // P19.15-T1 (ADR-0258): a premium table version.
  rateTables: { en: 'Premium table', id: 'Tabel premi' },
  uploadIntakes: { en: 'Upload', id: 'Unggahan' },
  intakeItems: { en: 'Upload card', id: 'Kartu unggahan' },
  illustrations: { en: 'Illustration', id: 'Ilustrasi' },
  // P19.37 (ADR-0296 §8): an agent's *Premi tidak sesuai?*.
  premiumReports: { en: 'Agent report', id: 'Laporan agen' },
  proposals: { en: 'Proposal', id: 'Proposal' },
  fnaAnalyses: { en: 'Financial Needs Analysis', id: 'Financial Needs Analysis' },
  kpmBranding: { en: 'KPM branding', id: 'Tampilan KPM' },
  ratioDefinitions: { en: 'Ratio', id: 'Rasio' },
  recruitmentPlaybooks: { en: 'Recruitment playbook', id: 'Panduan rekrutmen' },
  templates: { en: 'Template', id: 'Template perusahaan' },
  trainingCategories: { en: 'Training category', id: 'Kategori training' },
  trainingModules: { en: 'Training module', id: 'Modul training' },
  trainingProgress: { en: 'Training progress', id: 'Progres training' },
  trainingSkills: { en: 'Training skill', id: 'Skill training' },
  transferRequests: { en: 'Transfer request', id: 'Permintaan perpindahan' },
  users: { en: 'Account', id: 'Akun' },
  userInvitations: { en: 'Invitation', id: 'Undangan' },
  // P19.32-T3 (ADR-0291 §4): a staff admin's invitation.
  staffInvitations: { en: 'Staff admin invitation', id: 'Undangan staf' },
  // P19.23-T6 (ADR-0279): the platform console's own records.
  announcements: { en: 'Announcement', id: 'Pengumuman' },
  agencyUpdates: { en: 'Agency Update', id: 'Agency Update' },
  platformSettings: { en: 'Platform settings', id: 'Pengaturan platform' },
} as const satisfies Record<string, Message>;

/** A template section's name, by the kind its rows hold — the template editor's own words (`admin-template.tsx`). */
const SECTIONS = {
  activity_taxonomy: { en: 'Activities & ratios', id: 'Aktivitas & rasio' },
  ratio_set: { en: 'Activities & ratios', id: 'Aktivitas & rasio' },
  lead_pipeline: { en: 'Lead pipeline', id: 'Pipeline lead' },
  activation_checklist: { en: 'Activation checklist', id: 'Checklist aktivasi' },
  training_taxonomy: { en: 'Training section', id: 'Bagian Training' },
  capability_ladder: { en: 'Capability Mapping section', id: 'Bagian Capability Mapping' },
  event_types: { en: 'Events section', id: 'Bagian Events' },
  campaign_kinds: { en: 'Campaign kinds', id: 'Jenis campaign' },
  recruitment_playbook: { en: 'Recruitment', id: 'Rekrutmen' },
  advanced_analytics: { en: 'Advanced analytics section', id: 'Bagian Advanced analytics' },
  branding: { en: 'Branding section', id: 'Bagian Tampilan' },
} as const satisfies Record<string, Message>;

export const AUDIT_ACTION_LABELS = messages('modules/audit/actions', ACTIONS);
export const AUDIT_TARGET_LABELS = messages('modules/audit/targets', TARGETS);
export const AUDIT_SECTION_LABELS = messages('modules/audit/sections', SECTIONS);

/** Every action this catalogue names: what `audit-labels.spec.ts` compares the tree's actions with. */
export const LABELLED_ACTIONS: readonly string[] = Object.keys(ACTIONS);

/**
 * **An action, in the reader's words**: its label, written with the KPM's code where it names one — or, for an action
 * nobody labelled (a row written before its label, say), the action as recorded, so the page still says what it is.
 */
export function actionLabel(action: string, reader: Reader, kpm: string | null = null): string {
  const entry = (ACTIONS as Record<string, ActionEntry>)[action];
  if (!entry) return action;
  return render(typeof entry === 'function' ? entry({ kpm }) : entry, reader);
}

/** The kind of thing a collection holds, in the reader's words; the collection itself where nothing names it. */
export function targetKindLabel(collection: string, reader: Reader): string {
  const entry = (TARGETS as Record<string, Message>)[collection];
  return entry ? render(entry, reader) : collection;
}

/** A template section's name, in the reader's words, by its kind; `null` for a kind nothing names. */
export function sectionLabel(kind: string, reader: Reader): string | null {
  const entry = (SECTIONS as Record<string, Message>)[kind];
  return entry ? render(entry, reader) : null;
}
