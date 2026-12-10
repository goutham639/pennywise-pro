-- Harden audit_logs inserts (2026-12-10).
-- Before: any signed-in user could append rows about themselves with any action,
-- e.g. a client forging "transaction_verified" in their own history, with unbounded metadata.
-- After: self-targeted rows cannot use advisor-only actions; metadata capped at 8 KB;
-- unused table privileges revoked. Superadmin rows (client_assigned, user_role_updated)
-- are written by SECURITY DEFINER RPCs and are not affected by RLS.
begin;

drop policy if exists "Authenticated users can append own audit events" on public.audit_logs;

create policy "Authenticated users can append own audit events" on public.audit_logs
  for insert to authenticated
  with check (
    auth.uid() = actor_id
    and pg_column_size(metadata) <= 8192
    and (
      public.is_assigned_admin(target_client_id)
      or (
        (target_client_id is null or target_client_id = auth.uid())
        and action not in (
          'transaction_verified',
          'admin_verified_bank_statement',
          'appointment_confirmed',
          'client_inquiry_answered',
          'client_assigned',
          'user_role_updated',
          'missing_document_requested'
        )
      )
    )
  );

revoke all on public.audit_logs from anon;
revoke truncate, trigger, references on public.audit_logs from authenticated;

commit;
