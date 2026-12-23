-- A folder's colour, one of the course colours, shown on its tab. Folders made before have none: the app gives them one
-- from their place in the list until the person picks another.
ALTER TABLE "course_folder" ADD COLUMN "color" TEXT;
ALTER TABLE course_folder ADD CONSTRAINT course_folder_color CHECK (
  color IS NULL OR color IN ('blue', 'indigo', 'violet', 'purple', 'pink', 'rose', 'red', 'orange', 'amber', 'lime', 'emerald', 'teal', 'cyan', 'brown', 'slate', 'black')
);
