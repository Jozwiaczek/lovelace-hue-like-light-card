import { HomeAssistant } from 'custom-card-helpers';

/**
 * Renames scene group in the dashboard config (storage mode), so the new name is kept.
 */
export class SceneGroupRenamer {
    private static readonly CardType = 'custom:hue-like-light-card';

    /**
     * Renames the group in the config of current dashboard and saves it.
     * @param sceneEntities Scenes of the group - only cards with these scenes are changed.
     * @throws Error when the dashboard cannot be loaded or saved, or the card is not found.
     */
    public static async saveToDashboard(hass: HomeAssistant, sceneEntities: string[], section: string | undefined, oldName: string, newName: string) {
        const dashboard = window.location.pathname.split('/')[1];
        const urlPath = dashboard === 'lovelace' ? null : dashboard;

        const config = await hass.callWS<Record<string, unknown>>({ type: 'lovelace/config', url_path: urlPath });
        const changed = SceneGroupRenamer.renameInConfig(config, sceneEntities, section, oldName, newName);
        if (!changed)
            throw new Error(`Scene group '${oldName}' not found in the config of dashboard '${dashboard}'.`);

        await hass.callWS({ type: 'lovelace/config/save', url_path: urlPath, config: config });
    }

    /**
     * Renames the group in all hue-like-light-cards of the config (recursively), which contain some of the passed scenes in this group.
     * @returns number of changed scenes
     */
    public static renameInConfig(config: unknown, sceneEntities: string[], section: string | undefined, oldName: string, newName: string): number {
        if (Array.isArray(config)) {
            return config.reduce((count: number, item) => count + SceneGroupRenamer.renameInConfig(item, sceneEntities, section, oldName, newName), 0);
        }
        if (!config || typeof config !== 'object') {
            return 0;
        }

        const obj = config as Record<string, unknown>;
        if (obj.type === SceneGroupRenamer.CardType && Array.isArray(obj.scenes)) {
            return SceneGroupRenamer.renameInScenes(obj.scenes, sceneEntities, section, oldName, newName);
        }

        return Object.values(obj).reduce((count: number, value) => count + SceneGroupRenamer.renameInConfig(value, sceneEntities, section, oldName, newName), 0);
    }

    private static renameInScenes(scenes: unknown[], sceneEntities: string[], section: string | undefined, oldName: string, newName: string): number {
        const text = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined;
        const groupScenes = scenes.filter(s => s && typeof s === 'object'
            && text((s as Record<string, unknown>).group) === oldName
            && text((s as Record<string, unknown>).section) === section) as Record<string, unknown>[];

        // only the card whose group has exactly these scenes (another card can share some scenes and the group name)
        const entities = new Set(groupScenes.map(s => s.entity));
        const isThisCard = entities.size === new Set(sceneEntities).size && sceneEntities.every(e => entities.has(e));
        if (!isThisCard)
            return 0;

        groupScenes.forEach(scene => scene.group = newName);
        return groupScenes.length;
    }
}
