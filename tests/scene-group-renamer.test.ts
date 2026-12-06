import { SceneGroupRenamer } from '../src/core/scene-group-renamer';

describe('SceneGroupRenamer', () => {
    const dashboard = () => ({
        views: [{
            sections: [{
                cards: [{
                    type: 'vertical-stack',
                    cards: [
                        {
                            type: 'custom:hue-like-light-card',
                            scenes: [
                                'scene.a',
                                { entity: 'scene.d1', group: 'Basic', section: 'Desk' },
                                { entity: 'scene.d2', group: 'Basic', section: 'Desk' },
                                { entity: 'scene.r1', group: 'Basic', section: 'Room' },
                                { entity: 'scene.o1', group: 'Other' }
                            ]
                        },
                        {
                            // another card with the same group, but other scenes
                            type: 'custom:hue-like-light-card',
                            scenes: [{ entity: 'scene.z', group: 'Basic', section: 'Desk' }]
                        }
                    ]
                }]
            }]
        }]
    });

    it('renames group in its section of the card with its scenes only', () => {
        const config = dashboard();
        const count = SceneGroupRenamer.renameInConfig(config, ['scene.d1', 'scene.d2'], 'Desk', 'Basic', 'Defaults');

        expect(count).toBe(2);
        const cards = config.views[0].sections[0].cards[0].cards;
        expect(cards[0].scenes).toStrictEqual([
            'scene.a',
            { entity: 'scene.d1', group: 'Defaults', section: 'Desk' },
            { entity: 'scene.d2', group: 'Defaults', section: 'Desk' },
            { entity: 'scene.r1', group: 'Basic', section: 'Room' },
            { entity: 'scene.o1', group: 'Other' }
        ]);
        expect(cards[1].scenes).toStrictEqual([{ entity: 'scene.z', group: 'Basic', section: 'Desk' }]);
    });

    it('renames group without section', () => {
        const config = dashboard();
        expect(SceneGroupRenamer.renameInConfig(config, ['scene.o1'], undefined, 'Other', 'Misc')).toBe(1);
        expect(config.views[0].sections[0].cards[0].cards[0].scenes[4]).toStrictEqual({ entity: 'scene.o1', group: 'Misc' });
    });

    it('returns 0 when the group is not found', () => {
        expect(SceneGroupRenamer.renameInConfig(dashboard(), ['scene.x'], 'Desk', 'Basic', 'Defaults')).toBe(0);
    });
});
