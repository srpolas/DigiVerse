PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL,
  exam_code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'main' CHECK (category IN ('main', 'model', 'class_test')),
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('draft', 'scheduled', 'in_progress', 'completed', 'archived')),
  result_status TEXT NOT NULL DEFAULT 'draft' CHECK (result_status IN ('draft', 'published')),
  is_visible INTEGER NOT NULL DEFAULT 1 CHECK (is_visible IN (0, 1)),
  result_sheet_name TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, exam_code),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id)
);

CREATE INDEX IF NOT EXISTS exams_school_class_date_idx ON exams (school_id, class_id, starts_on DESC);

CREATE TABLE IF NOT EXISTS exam_subjects (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  teacher_id TEXT,
  full_mark REAL NOT NULL DEFAULT 100 CHECK (full_mark > 0),
  pass_mark REAL NOT NULL DEFAULT 33 CHECK (pass_mark >= 0 AND pass_mark <= full_mark),
  marking_types TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, exam_id, subject_id),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, exam_id) REFERENCES exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects(school_id, id),
  FOREIGN KEY (teacher_id) REFERENCES teachers(id)
);

CREATE TABLE IF NOT EXISTS exam_marks (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  exam_subject_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  marks TEXT NOT NULL DEFAULT '{}',
  is_absent INTEGER NOT NULL DEFAULT 0 CHECK (is_absent IN (0, 1)),
  remarks TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, exam_subject_id, student_id),
  FOREIGN KEY (school_id, exam_subject_id) REFERENCES exam_subjects(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS exam_marks_subject_idx ON exam_marks (school_id, exam_subject_id);
