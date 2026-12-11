#!/bin/bash
# Puts data/books.json (and data/books-state.json, the author cursor) into the newest commit of the orphan "data"
# branch (update-books.yml). See save-data-files.sh. Test hook: SAVE_REMOTE.
exec bash "$(dirname "$0")/save-data-files.sh" books data/books.json data/books-state.json
