pub use super::_entities::app_user::{ActiveModel, Entity, Model};
use sea_orm::entity::prelude::*;
pub type AppUser = Entity;

impl ActiveModelBehavior for ActiveModel {}
