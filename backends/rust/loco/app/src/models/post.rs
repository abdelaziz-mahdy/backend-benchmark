pub use super::_entities::post::{ActiveModel, Entity, Model};
use sea_orm::entity::prelude::*;
pub type Post = Entity;

impl ActiveModelBehavior for ActiveModel {}
