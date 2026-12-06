import { HueLikeLightCardConfig } from '../src/types/config';
import { Consts } from '../src/types/consts';
import { HueLikeLightCardConfigInterface, KnownIconSize, SceneConfig, SceneGroup, SceneProvider, SliderType } from '../src/types/types-config';

describe('Config parse', () => {
    it('parse default config', () => {
        const c = {
            entity: 'light.test'
        };

        const config = new HueLikeLightCardConfig(c);

        expect(config.entity).toBe('light.test');
        expect(config.getEntities().getIdList()).toStrictEqual(['light.test']);

        expect(config.iconSize).toBe(Consts.IconSize[KnownIconSize.Original]);
        expect(config.sceneProvider).toStrictEqual([SceneProvider.HaScenes]);
    });

    it('parse hueScreenSlider inherits slider when unset', () => {
        expect(new HueLikeLightCardConfig({ entity: 'light.test' }).hueScreenSlider).toBe(SliderType.Default);
        expect(new HueLikeLightCardConfig({ entity: 'light.test', slider: 'none' }).hueScreenSlider).toBe(SliderType.None);
        expect(new HueLikeLightCardConfig({ entity: 'light.test', slider: 'hue' }).hueScreenSlider).toBe(SliderType.Hue);
    });

    it('parse explicit hueScreenSlider', () => {
        const config = new HueLikeLightCardConfig({ entity: 'light.test', slider: 'none', hueScreenSlider: 'hue' });
        expect(config.slider).toBe(SliderType.None);
        expect(config.hueScreenSlider).toBe(SliderType.Hue);

        expect(new HueLikeLightCardConfig({ entity: 'light.test', slider: 'hue', hueScreenSlider: 'none' }).hueScreenSlider).toBe(SliderType.None);
        expect(() => new HueLikeLightCardConfig({ entity: 'light.test', hueScreenSlider: 'bogus' })).toThrow();
    });

    it('parse sceneProvider', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            sceneProvider: [SceneProvider.ScenePresets, SceneProvider.HaScenes]
        });

        expect(config.sceneProvider).toStrictEqual([SceneProvider.ScenePresets, SceneProvider.HaScenes]);
    });

    it('parse unset sceneProvider', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test'
        });

        expect(config.sceneProvider).toStrictEqual([SceneProvider.HaScenes]);
    });

    it('parse set empty sceneProvider', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            sceneProvider: []
        });

        expect(config.sceneProvider).toStrictEqual([]);
    });

    // IconSize
    it('parse icon size enum', () => {
        const c = {
            entity: 'light.test',
            iconSize: 'Big'
        };

        const config = new HueLikeLightCardConfig(c);

        expect(config.iconSize).toBe(Consts.IconSize[KnownIconSize.Big]);
    });

    it('parse icon size number', () => {
        const c = {
            entity: 'light.test',
            iconSize: 1.7569
        };

        const config = new HueLikeLightCardConfig(c);

        expect(config.iconSize).toBe(1.7569);
    });

    it('parse icon size error', () => {
        const c = {
            entity: 'light.test',
            iconSize: 'bigger'
        };

        expect(() => {
            new HueLikeLightCardConfig(c);
        }).toThrow();
    });

    it('parse icon size bool error', () => {
        const c = {
            entity: 'light.test',
            iconSize: true
        };
        const cTyped = (c as unknown) as HueLikeLightCardConfigInterface;

        expect(() => {
            new HueLikeLightCardConfig(cTyped);
        }).toThrow();
    });

    // LiveUpdate
    it('parse default liveUpdate', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test'
        });

        expect(config.liveUpdate).toBe(true);
    });

    it('parse liveUpdate false', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            liveUpdate: false
        });

        expect(config.liveUpdate).toBe(false);
    });

    // Scene groups and sections
    it('parse scene group and section', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: [
                'scene.a',
                { entity: 'scene.b', group: '  Winter  ', section: ' Desk ' } as SceneConfig,
                { entity: 'scene.c', group: '', section: '' } as SceneConfig
            ]
        });

        expect(config.scenes.map(s => s.group)).toStrictEqual([undefined, 'Winter', undefined]);
        expect(config.scenes.map(s => s.section)).toStrictEqual([undefined, 'Desk', undefined]);
    });

    it('parse invalid scene group', () => {
        expect(() => new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: [{ entity: 'scene.a', group: 5 } as unknown as SceneConfig]
        })).toThrow('invalid \'group\'');
    });

    it('get scene sections merges groups at the position of the first scene', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: [
                { entity: 'scene.a' } as SceneConfig,
                { entity: 'scene.x1', group: 'X' } as SceneConfig,
                { entity: 'scene.b' } as SceneConfig,
                { entity: 'scene.y1', group: 'Y' } as SceneConfig,
                { entity: 'scene.x2', group: 'X' } as SceneConfig
            ]
        });

        const sections = config.getSceneSections();
        expect(sections.length).toBe(1);
        expect(sections[0].title).toBeUndefined();
        const items = sections[0].items;
        expect(items.map(i => i instanceof SceneGroup ? 'group:' + i.title : i.entity))
            .toStrictEqual(['scene.a', 'group:X', 'scene.b', 'group:Y']);
        expect((items[1] as SceneGroup).scenes.map(s => s.entity)).toStrictEqual(['scene.x1', 'scene.x2']);

        // same instances on repeated call
        expect(config.getSceneSections()).toBe(sections);
    });

    it('get scene sections - scenes without section first, groups per section', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: [
                { entity: 'scene.d1', section: 'Desk' } as SceneConfig,
                { entity: 'scene.d2', section: 'Desk', group: 'Basic' } as SceneConfig,
                { entity: 'scene.a' } as SceneConfig,
                { entity: 'scene.r1', section: 'Room', group: 'Basic' } as SceneConfig,
                { entity: 'scene.d3', section: 'Desk', group: 'Basic' } as SceneConfig
            ]
        });

        const sections = config.getSceneSections();
        expect(sections.map(x => x.title)).toStrictEqual([undefined, 'Desk', 'Room']);
        expect(sections.map(x => x.items.map(i => i instanceof SceneGroup ? 'group:' + i.title + ':' + i.scenes.length : i.entity)))
            .toStrictEqual([['scene.a'], ['scene.d1', 'group:Basic:2'], ['group:Basic:1']]);
    });

    it('rename scene group', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: [
                { entity: 'scene.d1', section: 'Desk', group: 'Basic' } as SceneConfig,
                { entity: 'scene.r1', section: 'Room', group: 'Basic' } as SceneConfig
            ]
        });

        const sections = config.getSceneSections();
        const group = sections[0].items[0] as SceneGroup;
        const renamed = config.renameSceneGroup(group, 'Defaults');

        expect(renamed.title).toBe('Defaults');
        expect(renamed.section).toBe('Desk');
        expect(config.scenes.map(s => s.group)).toStrictEqual(['Defaults', 'Basic']);

        // cache is invalidated
        expect(config.getSceneSections()).not.toBe(sections);
    });

    it('get scene sections without groups returns all scenes', () => {
        const config = new HueLikeLightCardConfig({
            entity: 'light.test',
            scenes: ['scene.a', 'scene.b']
        });

        expect(config.getSceneSections()[0].items.map(i => (i as SceneConfig).entity)).toStrictEqual(['scene.a', 'scene.b']);
    });
});
