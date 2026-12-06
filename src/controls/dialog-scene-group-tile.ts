import { forwardHaptic } from 'custom-card-helpers';
import { css, html, nothing, PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { SceneData, SceneGroup } from '../types/types-config';
import { HueDialogTile, ITileEventDetail } from './dialog-tile';

export interface ISceneGroupOpenEventDetail extends ITileEventDetail {
    group: SceneGroup;
}

/**
 * Represents tile of scene group in HueDialog - collage of its scenes, opens the group panel on click.
 */
@customElement(HueDialogSceneGroupTile.ElementName)
export class HueDialogSceneGroupTile extends HueDialogTile {
    public static override readonly ElementName = HueDialogTile.ElementName + '-scene-group';

    /** Maximum of scenes shown in the collage. */
    private static readonly MaxCollageItems = 6;
    private static readonly collageItemSize = 22; // px
    private static readonly collageGap = 4; // px

    @property()
    public group: SceneGroup;

    private _scenes: SceneData[] = [];

    protected override updateHassDependentProps() {
        if (this._hass) {
            this._scenes.forEach(s => s.hass = this._hass);
        }
    }

    protected override willUpdate(changedProps: PropertyValues) {
        if (changedProps.has('group')) {
            this._scenes = (this.group?.scenes ?? [])
                .slice(0, HueDialogSceneGroupTile.MaxCollageItems)
                .map(c => new SceneData(c));
            this.updateHassDependentProps();
        }
    }

    protected override getEntityId(): string | undefined {
        return undefined;
    }

    protected override tileClicked() {
        forwardHaptic('light');

        this.dispatchEvent(new CustomEvent<ISceneGroupOpenEventDetail>('group-open', {
            detail: {
                tileElement: this,
                group: this.group
            }
        }));
    }

    protected override updated(): void {
        // nothing to update
    }

    private renderCollageItem(scene: SceneData) {
        const picture = scene.getPicture();
        if (picture) {
            return html`<div class='item picture' style='background-image:url("${picture}")'></div>`;
        }

        return html`<div class='item color'><ha-icon icon='${scene.getIcon('mdi:palette') || 'mdi:palette'}'></ha-icon></div>`;
    }

    protected override render() {
        if (!this.group || !this._hass) {
            return nothing;
        }

        return html`
        <div class='hue-tile scene-group' title='${this.group.title}'>
            <div class='collage'>
                ${this._scenes.map(s => this.renderCollageItem(s))}
            </div>
            <div class='title'>
                <span>${this.group.title}</span>
            </div>
        </div>
        `;
    }

    public static override get styles() {
        return [
            HueDialogTile.hueDialogStyle,
            css`
    .scene-group {
        cursor: pointer;
    }
    .scene-group .collage {
        height: calc(100% - ${HueDialogTile.titleHeight}px);
        display: grid;
        grid-template-columns: repeat(3, ${HueDialogSceneGroupTile.collageItemSize}px);
        grid-auto-rows: ${HueDialogSceneGroupTile.collageItemSize}px;
        gap: ${HueDialogSceneGroupTile.collageGap}px;
        justify-content: center;
        align-content: center;
    }
    .scene-group .item {
        width: ${HueDialogSceneGroupTile.collageItemSize}px;
        height: ${HueDialogSceneGroupTile.collageItemSize}px;
        border-radius: 50%;
        background-position: center;
        background-size: cover;
    }
    .scene-group .item.color {
        background: darkgoldenrod;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .scene-group .item.color ha-icon {
        --mdc-icon-size: 15px;
        color: white;
    }
    `];
    }
}
