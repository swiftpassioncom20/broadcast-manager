export type Role = 'owner' | 'manager' | 'staff';
export type Status = 'pending' | 'in_progress' | 'done' | 'problem' | 'skipped';
export type HistoryStatus = 'in_progress' | 'done' | 'problem' | 'cancelled';

export interface Profile {
  id: string; full_name: string; email: string; avatar_path: string | null; position: string | null; role: Role; is_active: boolean;
  can_edit_catalog: boolean; page_access: 'assigned' | 'all'; ui_prefs: Record<string, unknown>;
}
export interface Category { id: string; name: string; color: string; sort_order: number; is_active: boolean }
export interface FileRef { path: string; name: string; mime: string; size: number }
export interface Sku { id: string; sku: string; name: string; cat: string | null }

export interface Plan { id: string; at: string; type: string | null; promotion: string | null; message: string | null; product_ids: string[]; done: boolean }
export interface ActiveJob { id: string; by: string; name: string; started_at: string; work_date: string; schedule_id: string | null; skus: string[] }
export interface BoardRow {
  page_id: string; page_name: string; fb_page_id: string | null; page_url: string | null; inbox_url: string | null; products: Sku[]; category_ids: string[];
  assignee_id: string | null; status: Status; count_today: number; last_broadcast_at: string | null; days_since: number | null; note: string | null;
  problem_reason: string | null; active: ActiveJob | null; plans: Plan[]; created_at: string;
}

export interface HistoryRow {
  id: string; page_id: string; schedule_id: string | null; work_date: string; round_no: number; status: HistoryStatus; assignee_name: string | null; broadcaster_id: string;
  broadcaster_name: string; page_name: string; category_names: string; started_at: string; finished_at: string | null; broadcast_type: string | null; promotion: string | null;
  message: string | null; recipients: number | null; replies: number | null; orders: number | null; sales: number | null; note: string | null;
  products: { sku: string; name: string }[]; files: FileRef[];
}
export interface HistoryResult { total: number; done: number; problem: number; in_progress: number; cancelled: number; orders: number | null; sales: number | null; rows: HistoryRow[] }

export interface CatProduct { id: string; sku: string; name: string; category_id: string | null; is_active: boolean; note: string | null; page_ids: string[] }
export interface CatPage {
  id: string; name: string; fb_page_id: string | null; page_url: string | null; inbox_url: string | null; category_id: string | null; default_assignee_id: string | null;
  is_active: boolean; note: string | null; last_broadcast_at: string | null; days_since: number | null; product_ids: string[];
}
export interface Catalog { can_edit: boolean; products: CatProduct[]; pages: CatPage[] }

export interface Schedule {
  id: string; scheduled_at: string; work_date: string; assignee_id: string | null; broadcast_type: string | null; promotion: string | null; message: string | null; note: string | null;
  status: 'planned' | 'cancelled'; pages: { id: string; name: string; active: boolean; status: Status }[]; products: { id: string; sku: string; name: string }[]; files: FileRef[];
}

export interface Settings {
  company: { name: string; logo_path: string | null }; broadcast_types: string[]; statuses: Record<Status, { label: string; color: string }>;
  overdue_days: number; stuck_minutes: number; date_format: 'short' | 'long' | 'numeric'; notifications: Record<string, boolean>;
}
export interface Notice { id: string; type: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }
