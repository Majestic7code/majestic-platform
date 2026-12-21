-- MAJESTIC Platform — PostgreSQL Migration 002: RLS & Immutable Triggers

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE moderator_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE participation_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Immutable append-only trigger for credit_ledger and audit_logs
CREATE OR REPLACE FUNCTION prevent_row_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Tabela % é imutável: operações % não são permitidas.', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_credit_ledger_immutable ON credit_ledger;
CREATE TRIGGER trg_credit_ledger_immutable
BEFORE UPDATE OR DELETE ON credit_ledger
FOR EACH ROW EXECUTE FUNCTION prevent_row_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_row_mutation();

-- Protect single SUPERADMIN against demotion or deletion
CREATE OR REPLACE FUNCTION protect_superadmin_role()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.role = 'superadmin' THEN
    RAISE EXCEPTION 'A conta SUPERADMIN é imutável e não pode ser removida ou rebaixada.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_superadmin ON user_roles;
CREATE TRIGGER trg_protect_superadmin
BEFORE UPDATE OR DELETE ON user_roles
FOR EACH ROW EXECUTE FUNCTION protect_superadmin_role();

-- Example RLS isolation policies (bind app.current_auth_uid in connection pool middleware)
CREATE POLICY profiles_owner_select ON profiles
  FOR SELECT USING (auth_uid = current_setting('app.current_auth_uid', true));

CREATE POLICY credit_accounts_owner_select ON credit_accounts
  FOR SELECT USING (
    user_id = (SELECT id FROM profiles WHERE auth_uid = current_setting('app.current_auth_uid', true))
  );

CREATE POLICY credit_ledger_owner_select ON credit_ledger
  FOR SELECT USING (
    user_id = (SELECT id FROM profiles WHERE auth_uid = current_setting('app.current_auth_uid', true))
  );

CREATE POLICY notifications_owner_select ON notifications
  FOR SELECT USING (
    user_id = (SELECT id FROM profiles WHERE auth_uid = current_setting('app.current_auth_uid', true))
  );
