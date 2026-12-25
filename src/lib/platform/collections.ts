/**
 * Nomes das coleções do Firestore num lugar só. O acesso a dados das rotas
 * fica nos `repository.server.ts` de cada domínio, sempre a partir daqui,
 * para que um nome de coleção nunca seja digitado solto (e errado) numa rota.
 * Só constantes: pode ser importado pelo cliente.
 */
export const COLLECTIONS = {
  cacheTags: 'cacheTags',
  cardDeclines: 'cardDeclines',
  carts: 'carts',
  catalogDrafts: 'catalogDrafts',
  conversations: 'conversations',
  coupons: 'coupons',
  emailVerifications: 'email_verifications',
  geocache: 'geocache',
  inventory: 'inventory',
  loginChallenges: 'login_challenges',
  loginTickets: 'login_tickets',
  maintenance: 'maintenance',
  maintenanceQueue: 'maintenance_queue',
  nfeDocs: 'nfeDocs',
  notifications: 'notifications',
  ops: 'ops',
  orderRisk: 'orderRisk',
  orders: 'orders',
  passkeys: 'passkeys',
  passwordResets: 'password_resets',
  pecas: 'pecas',
  piiAccessLog: 'piiAccessLog',
  products: 'products',
  pushTokens: 'pushTokens',
  restockRequests: 'restockRequests',
  returns: 'returns',
  reviews: 'reviews',
  secureConfig: 'secureConfig',
  settings: 'settings',
  sharedCarts: 'sharedCarts',
  staffDevices: 'staffDevices',
  staffRevoked: 'staffRevoked',
  stats: 'stats',
  stockAlerts: 'stockAlerts',
  team: 'team',
  trackingCache: 'trackingCache',
  userDevices: 'userDevices',
  users: 'users',
  webhookDeliveries: 'webhook_deliveries',
  wishlists: 'wishlists',
} as const;

/** Subcoleção comum: `notifications/{seller}/items`, `conversations/{id}/messages`... */
export const SUBCOLLECTIONS = {
  items: 'items',
  messages: 'messages',
} as const;
