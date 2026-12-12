use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::models::_entities::{app_user, post};

/// The feed's user: the row without its email.
#[derive(Serialize)]
pub struct UserDto {
    pub id: i32,
    pub name: String,
    pub bio: String,
}

impl From<app_user::Model> for UserDto {
    fn from(m: app_user::Model) -> Self {
        Self {
            id: m.id,
            name: m.name,
            bio: m.bio,
        }
    }
}

/// A post in a feed: the row without its user_id.
#[derive(Serialize)]
pub struct FeedPostDto {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

impl From<post::Model> for FeedPostDto {
    fn from(m: post::Model) -> Self {
        Self {
            id: m.id,
            title: m.title,
            body: m.body,
            created_at: m.created_at.with_timezone(&Utc),
        }
    }
}

#[derive(Serialize)]
pub struct FeedDto {
    pub user: UserDto,
    pub posts: Vec<FeedPostDto>,
    pub count: usize,
}

/// One post, as `GET /posts/{id}` and `POST /posts/` answer it.
#[derive(Serialize)]
pub struct PostDto {
    pub id: i64,
    pub user_id: i32,
    pub title: String,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

impl From<post::Model> for PostDto {
    fn from(m: post::Model) -> Self {
        Self {
            id: m.id,
            user_id: m.user_id,
            title: m.title,
            body: m.body,
            created_at: m.created_at.with_timezone(&Utc),
        }
    }
}

#[derive(Deserialize, Validate)]
pub struct FeedParams {
    #[validate(range(min = 1, max = 50))]
    pub limit: Option<u64>,
}

#[derive(Deserialize, Validate)]
pub struct CreatePost {
    #[validate(length(min = 1, max = 200))]
    pub title: String,
    #[validate(length(min = 1, max = 5000))]
    pub body: String,
}
