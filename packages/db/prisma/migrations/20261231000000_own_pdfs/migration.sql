-- A person's own PDFs, made in the app from their photos, are kept beside their photos and recordings (kind pdf).
ALTER TABLE study_file DROP CONSTRAINT study_file_kind;
ALTER TABLE study_file ADD CONSTRAINT study_file_kind CHECK (kind IN ('photo', 'audio', 'pdf', 'upload'));
