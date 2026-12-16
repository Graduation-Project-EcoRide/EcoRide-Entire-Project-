// Password hashing (NFR03): bcrypt cost 10, the same cost as the seed hashes.
const bcrypt = require('bcrypt');

const COST = 10;
const hash = password => bcrypt.hash(password, COST);
const verify = (password, passwordHash) => bcrypt.compare(password, passwordHash);

// A real bcrypt hash compared against when an account does not exist, so "no such account" and "wrong password" take the same time.
const DUMMY_HASH = '$2b$10$4J.wrSuxTSOnA.4yCjj9eOOQ55CrO.5agcPzY7SObb5XVxvW2k87S';

module.exports = { hash, verify, COST, DUMMY_HASH };
