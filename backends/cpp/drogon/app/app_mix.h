#pragma once

// Registers the app_mix routes (/feed/, /posts/, /posts/{id}) behind the
// JwtFilter; the notes routes stay unfiltered.
void registerAppMix();
