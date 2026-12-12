import { model, Schema } from 'mongoose';

const gameCatalogSettingsSchema = new Schema({
  _id: { type: String, required: true },
  enabled: { type: Boolean, required: true },
});

const GameCatalogSettings = model('GameCatalogSettings', gameCatalogSettingsSchema);
const settingsId = 'catalog';

export async function isGameCatalogEnabled(): Promise<boolean> {
  const settings = await GameCatalogSettings.findById(settingsId).lean();
  return settings?.enabled ?? true;
}

export async function setGameCatalogEnabled(enabled: boolean): Promise<void> {
  await GameCatalogSettings.updateOne({ _id: settingsId }, { enabled }, { upsert: true });
}
