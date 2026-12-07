export type Segment = 'college' | 'shs' | 'employees';
export const SEGMENTS: Segment[] = ['college', 'shs', 'employees'];
export const isSegment = (s: string | undefined): s is Segment => SEGMENTS.includes(s as Segment);

export interface User { id: number; name: string; email: string }
export interface Meta { types: Record<string, string>; origins: Record<string, string>; employee_categories: Record<string, string> }

export interface Paginated<T> { data: T[]; current_page: number; last_page: number; total: number; next_page_url: string | null; prev_page_url: string | null }

export interface StudentProfile {
  student_number: string | null; lrn: string | null; college_department: string | null; program: string | null;
  year_level: number | null; grade_level: number | null; track: string | null; strand: string | null;
}
export interface EmployeeProfile { employee_number: string | null; department: string | null; position: string | null; employee_category: string | null }

export interface RecordRow {
  id: number; institution_id: string; record_type: string; record_version: number;
  first_name: string; middle_name: string | null; last_name: string; suffix: string | null; full_name: string;
  email: string; status: 'active' | 'inactive'; status_reason: string | null; is_employee: boolean;
  record_origin: string; origin_label: string; updated_at: string | null;
  student: StudentProfile | null; employee: EmployeeProfile | null;
}

export interface Delivery {
  id: number; event: string; event_id: string; institution_id: string; record_version: number; status: string; attempts: number;
  last_status_code: number | null; last_error: string | null; next_retry_at: string | null; updated_at: string | null;
}
export interface LogEntry {
  id: number; created_at: string | null; direction: string; channel: string | null; method: string | null; endpoint: string | null;
  status_code: number | null; outcome: string; reference: string | null; duration_ms: number | null;
}
