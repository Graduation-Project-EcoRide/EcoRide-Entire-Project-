// Socket.io event names (documented in docs/socket-events.md; the docs test checks that every name below is described there).
module.exports = Object.freeze({
  // client -> server
  RIDE_JOIN: 'ride:join',
  RIDE_LEAVE: 'ride:leave',
  LOCATION_UPDATE: 'location:update', // phase B18

  // server -> client
  NOTIFICATION: 'notification',
  RIDE_LOCATION: 'ride:location', // B18
  RIDE_UPDATED: 'ride:updated',
  BOOKING_UPDATED: 'booking:updated',
  CHAT_MESSAGE: 'chat:message', // B21
  SETTINGS_UPDATED: 'settings:updated', // F58 (admin phase A7): a setting was changed, the apps reload GET /settings/public

  // server -> admin dashboard
  ADMIN_COUNTS: 'admin:counts', // B25
  ADMIN_VERIFICATION_ITEM: 'admin:verification_item', // B8
  ADMIN_TOPUP: 'admin:topup_submitted', // B11
  ADMIN_WITHDRAWAL: 'admin:withdrawal_requested', // B11
  ADMIN_TICKET: 'admin:ticket', // B20, B22
  ADMIN_FLAG: 'admin:flag', // B17, B26
});
