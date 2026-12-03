ALTER TABLE student_subjects
  ADD COLUMN subject_type TEXT NOT NULL DEFAULT 'Major'
  CHECK (subject_type IN ('Major', 'Fourth', 'Additional'));
