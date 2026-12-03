-- exam_marks references students by (school_id, id); make those referenced columns an explicit unique key.
CREATE UNIQUE INDEX IF NOT EXISTS students_school_id_id_fk_idx ON students (school_id, id);
