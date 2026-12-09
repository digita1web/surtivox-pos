export { runMigrations, type Migration, type SqlExecutor } from './runner.ts';
export {
  SYNC_TABLES, upsertSql, serverUpsertSql, stripLocalOnly, serverRowValues, rowValues, changedSinceSql, pullSql, rowStoreId,
  PUSH_LIMITS, PUSH_BATCH, chunkPushRows,
  SYNC_SCHEMA_VERSION, pullPageSql, PULL_FIRST_ID, tableSchema, tablesUpTo, tablesAddedAfter, serverSchemaOf,
  type SyncTable, type SyncMode, type StoreScope, type PushTableRows,
} from './sync.ts';
import { migration as m0000 } from './migrations/0000_init.ts';
import { migration as m0001 } from './migrations/0001_customers.ts';
import { migration as m0002 } from './migrations/0002_returns.ts';
import { migration as m0003 } from './migrations/0003_suppliers.ts';
import { migration as m0004 } from './migrations/0004_staff.ts';
import { migration as m0005 } from './migrations/0005_sync.ts';
import { migration as m0006 } from './migrations/0006_store_profile.ts';
import { migration as m0007 } from './migrations/0007_shops.ts';
import { migration as m0008 } from './migrations/0008_market_prices.ts';
import { migration as m0009 } from './migrations/0009_barcode_lookups.ts';
import { migration as m0010 } from './migrations/0010_local_settings.ts';
import { migration as m0011 } from './migrations/0011_catalog_client.ts';
import { migration as m0012 } from './migrations/0012_stock_counts.ts';
import { migration as m0013 } from './migrations/0013_sync_schema.ts';
import { migration as m0014 } from './migrations/0014_fractional_quantities.ts';

/** Ordered list of all migrations. Append new ones; never edit or remove. */
export const MIGRATIONS = [m0000, m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009, m0010, m0011, m0012, m0013, m0014] as const;
