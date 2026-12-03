PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS exam_routines (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  subject_id TEXT,
  exam_date TEXT,
  start_time TEXT,
  end_time TEXT,
  section_id TEXT,
  gender TEXT,
  religion TEXT,
  roll_range TEXT,
  room_no TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, exam_id) REFERENCES exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, section_id) REFERENCES sections(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS exam_routines_subject_idx
  ON exam_routines (school_id, exam_id, subject_id) WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS exam_routines_rooms_idx
  ON exam_routines (school_id, exam_id, subject_id, section_id);
