-- Store each book's ISBN (normalised to 13 digits) so a scan can be matched
-- exactly and the same book can't be added twice. Older books stay null.
alter table books add column if not exists isbn text;

create unique index if not exists books_isbn_key on books (isbn) where isbn is not null;
