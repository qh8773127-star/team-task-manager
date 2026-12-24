const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcrypt');
const pool = require('./db');
const { normalizeEmail } = require('../utils/email');

passport.use(
  new LocalStrategy({ usernameField: 'email' }, async (email, password, done) => {
    try {
      const normalizedEmail = normalizeEmail(email);
      const user = await pool.query(
        'SELECT id, name, email, password, email_verified, email_verified_at FROM users WHERE email = $1',
        [normalizedEmail],
      );

      if (user.rows.length === 0) {
        return done(null, false, { message: 'Incorrect email.' });
      }

      const isMatch = await bcrypt.compare(password, user.rows[0].password);

      if (!isMatch) {
        return done(null, false, { message: 'Incorrect password.' });
      }

      return done(null, user.rows[0]);
    } catch (err) {
      return done(err);
    }
  })
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const user = await pool.query(
      'SELECT id, name, email, email_verified, email_verified_at FROM users WHERE id = $1',
      [id],
    );
    done(null, user.rows[0]);
  } catch (err) {
    done(err);
  }
});

module.exports = passport;