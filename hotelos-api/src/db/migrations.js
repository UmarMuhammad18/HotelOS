'use strict';
/** Append only: position in this array is the schema version. Never edit an entry that has shipped. */
module.exports = [
  /* 1 */ `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE organisations (id TEXT PRIMARY KEY, name TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

  CREATE TABLE properties (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    name TEXT NOT NULL, city TEXT NOT NULL, currency TEXT NOT NULL, timezone TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
    wifi_name TEXT NOT NULL DEFAULT '', wifi_password TEXT NOT NULL DEFAULT '',
    check_in_time TEXT NOT NULL DEFAULT '15:00', check_out_time TEXT NOT NULL DEFAULT '11:00',
    quiet_hours_start TEXT NOT NULL DEFAULT '22:00', quiet_hours_end TEXT NOT NULL DEFAULT '07:00',
    next_task_ref INTEGER NOT NULL DEFAULT 1001, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE INDEX properties_org ON properties(org_id, position);

  CREATE TABLE users (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','manager','staff')), department TEXT,
    active INTEGER NOT NULL DEFAULT 1, demo_login INTEGER NOT NULL DEFAULT 0, must_change_password INTEGER NOT NULL DEFAULT 0,
    token_version INTEGER NOT NULL DEFAULT 1, kept_session TEXT, shift TEXT, last_seen_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE user_properties (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, property_id)) WITHOUT ROWID;
  CREATE INDEX user_properties_property ON user_properties(property_id);

  CREATE TABLE rooms (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    number TEXT NOT NULL, floor INTEGER NOT NULL, type TEXT NOT NULL CHECK (type IN ('standard','deluxe','suite')),
    rate_minor INTEGER NOT NULL DEFAULT 0, housekeeping TEXT NOT NULL DEFAULT 'clean' CHECK (housekeeping IN ('dirty','cleaning','clean','inspected')),
    out_of_order INTEGER NOT NULL DEFAULT 0, do_not_disturb INTEGER NOT NULL DEFAULT 0, note TEXT, last_cleaned_at TEXT, touched_at TEXT,
    UNIQUE (property_id, number));

  CREATE TABLE guests (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT, phone TEXT, language TEXT NOT NULL DEFAULT 'en',
    vip INTEGER NOT NULL DEFAULT 0, loyalty_tier TEXT NOT NULL DEFAULT 'none', notes TEXT NOT NULL DEFAULT '', accessibility TEXT,
    preferences TEXT NOT NULL DEFAULT '{}', anonymised_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX guests_name ON guests(property_id, last_name, first_name);
  CREATE INDEX guests_email ON guests(property_id, email);

  CREATE TABLE stays (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    guest_id TEXT NOT NULL REFERENCES guests(id) ON DELETE CASCADE, booking_ref TEXT NOT NULL COLLATE NOCASE,
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL, room_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('booked','in_house','departed','cancelled')),
    check_in TEXT NOT NULL, check_out TEXT NOT NULL, adults INTEGER NOT NULL DEFAULT 1, rate_minor INTEGER, source TEXT NOT NULL DEFAULT 'direct',
    checked_in_at TEXT, checked_out_at TEXT, created_at TEXT NOT NULL,
    UNIQUE (property_id, booking_ref), CHECK (check_out > check_in OR status = 'departed'));
  CREATE INDEX stays_ref ON stays(booking_ref);
  CREATE INDEX stays_guest ON stays(guest_id, check_in);
  CREATE INDEX stays_dates ON stays(property_id, check_in, check_out);
  CREATE INDEX stays_status ON stays(property_id, status);
  CREATE INDEX stays_room ON stays(room_id, status);

  CREATE TABLE folio_lines (
    id TEXT PRIMARY KEY, stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE, property_id TEXT NOT NULL,
    date TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL CHECK (category IN ('room','food','spa','extras','payment')),
    amount_minor INTEGER NOT NULL, external_id TEXT UNIQUE, created_at TEXT NOT NULL);
  CREATE INDEX folio_stay ON folio_lines(stay_id, amount_minor);
  CREATE INDEX folio_date ON folio_lines(property_id, date, category, amount_minor);

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, ref TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', department TEXT NOT NULL, priority TEXT NOT NULL, status TEXT NOT NULL,
    source TEXT NOT NULL, issue TEXT NOT NULL DEFAULT 'other', auto_routed INTEGER NOT NULL DEFAULT 0,
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL, guest_id TEXT REFERENCES guests(id) ON DELETE SET NULL,
    stay_id TEXT REFERENCES stays(id) ON DELETE SET NULL, assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    guest_title TEXT, guest_text TEXT, repeat_of TEXT,
    created_at TEXT NOT NULL, due_at TEXT, started_at TEXT, completed_at TEXT, touched_at TEXT, UNIQUE (property_id, ref));
  CREATE INDEX tasks_active ON tasks(property_id, status, created_at);
  CREATE INDEX tasks_completed ON tasks(property_id, completed_at);
  CREATE INDEX tasks_created ON tasks(property_id, created_at);
  CREATE INDEX tasks_room ON tasks(room_id, created_at);
  CREATE INDEX tasks_guest ON tasks(guest_id, created_at);
  CREATE INDEX tasks_stay ON tasks(stay_id, created_at);
  CREATE INDEX tasks_assignee ON tasks(assignee_id, status);
  CREATE TABLE task_events (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, text TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX task_events_task ON task_events(task_id, created_at);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY, stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE, property_id TEXT NOT NULL,
    author TEXT NOT NULL CHECK (author IN ('guest','staff','assistant')), author_name TEXT NOT NULL, text TEXT NOT NULL,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL, read_by_staff INTEGER NOT NULL DEFAULT 0, read_by_guest INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE INDEX messages_stay ON messages(stay_id, created_at);
  CREATE INDEX messages_unread ON messages(property_id, read_by_staff);

  CREATE TABLE suggestions (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    guest_id TEXT REFERENCES guests(id) ON DELETE CASCADE, stay_id TEXT REFERENCES stays(id) ON DELETE CASCADE, rule TEXT NOT NULL,
    title TEXT NOT NULL, reason TEXT NOT NULL, department TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    task_id TEXT, decided_at TEXT, created_at TEXT NOT NULL, UNIQUE (stay_id, rule));
  CREATE INDEX suggestions_status ON suggestions(property_id, status, created_at);

  CREATE TABLE handovers (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, shift TEXT NOT NULL,
    created_by TEXT NOT NULL, narrative TEXT NOT NULL, note TEXT, snapshot TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX handovers_property ON handovers(property_id, created_at);
  CREATE TABLE handover_acks (
    handover_id TEXT NOT NULL REFERENCES handovers(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (handover_id, user_id));

  CREATE TABLE notifications (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL, link TEXT, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE INDEX notifications_user ON notifications(user_id, property_id, created_at);
  CREATE TABLE push_tokens (
    token TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, stay_id TEXT REFERENCES stays(id) ON DELETE CASCADE,
    platform TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX push_user ON push_tokens(user_id);
  CREATE INDEX push_stay ON push_tokens(stay_id);

  CREATE TABLE activity (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    actor TEXT NOT NULL, actor_kind TEXT NOT NULL, text TEXT NOT NULL, room_number TEXT, created_at TEXT NOT NULL);
  CREATE INDEX activity_property ON activity(property_id, created_at);
  CREATE TABLE audit (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE, property_id TEXT,
    actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL);
  CREATE INDEX audit_org ON audit(org_id, created_at);

  CREATE TABLE offers (
    id TEXT PRIMARY KEY, stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE, kind TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT NOT NULL, price_minor INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'available', UNIQUE (stay_id, kind));
  CREATE TABLE reviews (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, stay_id TEXT UNIQUE REFERENCES stays(id) ON DELETE SET NULL,
    guest_name TEXT NOT NULL, rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT NOT NULL, source TEXT NOT NULL,
    response TEXT, responded_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX reviews_property ON reviews(property_id, created_at);

  CREATE TABLE rates (
    property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, room_type TEXT NOT NULL, date TEXT NOT NULL, rate_minor INTEGER NOT NULL,
    PRIMARY KEY (property_id, room_type, date)) WITHOUT ROWID;
  CREATE TABLE rate_suggestions (
    id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, room_type TEXT NOT NULL, date TEXT NOT NULL,
    current_minor INTEGER NOT NULL, suggested_minor INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL,
    UNIQUE (property_id, room_type, date));

  CREATE TABLE api_keys (
    id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE, property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    name TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, last_used_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE inbound_events (
    property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE, key TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (property_id, key)) WITHOUT ROWID;

  CREATE TABLE payments (
    session_id TEXT PRIMARY KEY, stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE, amount_minor INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', url TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX payments_stay ON payments(stay_id, status);
  CREATE TABLE stripe_events (id TEXT PRIMARY KEY, created_at TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE leads (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, company TEXT NOT NULL, rooms INTEGER, message TEXT, created_at TEXT NOT NULL);
  `,
  /* 2 */ `
  -- Set when someone starts an early check-out: the bill leaves out the nights from leaving_on, until midnight at the hotel.
  ALTER TABLE stays ADD COLUMN leaving_on TEXT;
  ALTER TABLE stays ADD COLUMN leaving_until TEXT;
  `,
];
