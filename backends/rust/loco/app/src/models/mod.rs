// sea-orm writes `pub enum Relation {}` for tables with no relations, and
// `cargo loco db entities` rewrites these files, so the allow lives here.
#[allow(unknown_lints, clippy::empty_enums)]
pub mod _entities;
pub mod app_user;
pub mod notes;
pub mod post;
