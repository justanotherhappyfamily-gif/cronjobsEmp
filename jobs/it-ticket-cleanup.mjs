import { getSupabase1 } from '../lib/env.mjs'

export async function run() {
  const supabase = getSupabase1()
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 30)
  const cutoffStr = cutoff.toISOString()

  const { data: ticketsToDelete } = await supabase
    .from('it_tickets')
    .select('id')
    .in('status', ['resolved', 'closed'])
    .lte('resolved_at', cutoffStr)
    .is('deleted_at', null)

  if (!ticketsToDelete?.length) {
    return { deleted: 0, date: new Date().toISOString().split('T')[0] }
  }

  const ticketIds = ticketsToDelete.map((t) => t.id)
  const { data: attachments } = await supabase
    .from('it_ticket_attachments')
    .select('file_path')
    .in('ticket_id', ticketIds)

  if (attachments?.length) {
    const paths = attachments.map((a) => a.file_path)
    await supabase.storage.from('it-attachments').remove(paths)
  }

  const { error } = await supabase.from('it_tickets').delete().in('id', ticketIds)
  if (error) throw new Error(error.message)

  return { deleted: ticketIds.length, date: new Date().toISOString().split('T')[0] }
}
