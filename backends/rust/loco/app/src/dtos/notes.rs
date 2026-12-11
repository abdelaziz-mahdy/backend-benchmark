use serde::{Deserialize, Serialize};

use crate::models::_entities::notes;

/// What the API returns for a note: the row without its timestamps.
#[derive(Serialize)]
pub struct NoteDto {
    pub id: i64,
    pub title: String,
    pub content: String,
}

impl From<notes::Model> for NoteDto {
    fn from(m: notes::Model) -> Self {
        Self {
            id: m.id,
            title: m.title,
            content: m.content,
        }
    }
}

#[derive(Deserialize)]
pub struct CreateNote {
    pub title: String,
    pub content: String,
}

#[derive(Deserialize)]
pub struct ListParams {
    pub limit: Option<u64>,
    pub offset: Option<u64>,
}
