PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS exam_students (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, exam_id, student_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS exam_students_exam_idx ON exam_students (school_id, exam_id, student_id);

CREATE TABLE IF NOT EXISTS exam_seat_tokens (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  token_number TEXT NOT NULL,
  room_no TEXT,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  UNIQUE (school_id, exam_id, student_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS exam_seat_tokens_exam_idx ON exam_seat_tokens (school_id, exam_id, token_number);
