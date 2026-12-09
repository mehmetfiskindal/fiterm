import { Component, type GeaElement } from '@geastack/core'
import { KeyCodes, toCtrlCode, toAltCode } from '../terminal/keys'

export interface ToolbarProps {
  // Sticky modifiers live in App: the native host consumes them when text typed on
  // the on-screen keyboard arrives, so the UI cannot own them.
  ctrlActive: boolean
  altActive: boolean
  onToggleCtrl: () => void
  onToggleAlt: () => void
  onClearModifiers: () => void
  onKey: (key: string) => void
  onClear: () => void
  onToggleKeyboard: () => void
  onScroll: (direction: number) => void
  onRotate: () => void
  onSelect: () => void
  onPaste: () => void
  onFontSizeChange: (delta: number) => void
}

export class Toolbar extends Component<GeaElement, ToolbarProps> {
  handleKeyClick(char: string, props?: ToolbarProps) {
    let keyToSend = char

    if (props?.ctrlActive) {
      keyToSend = toCtrlCode(char)
      props.onClearModifiers()
    } else if (props?.altActive) {
      keyToSend = toAltCode(char)
      props.onClearModifiers()
    }

    if (props?.onKey) {
      props.onKey(keyToSend)
    }
  }

  template(props?: ToolbarProps) {
    return (
      <div class="terminal-toolbar">
        <div class="toolbar-scroll">
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onToggleKeyboard()}
          >
            KBD
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onRotate()}
          >
            ROT
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onSelect()}
          >
            SEL
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onPaste()}
          >
            PASTE
          </button>
          <button
            class={`toolbar-btn modifier ${props?.ctrlActive ? 'active' : ''}`}
            onClick={() => props?.onToggleCtrl()}
          >
            CTRL
          </button>
          <button
            class={`toolbar-btn modifier ${props?.altActive ? 'active' : ''}`}
            onClick={() => props?.onToggleAlt()}
          >
            ALT
          </button>
          <button
            class="toolbar-btn"
            onClick={() => this.handleKeyClick(KeyCodes.ESC, props)}
          >
            ESC
          </button>
          <button
            class="toolbar-btn"
            onClick={() => this.handleKeyClick(KeyCodes.TAB, props)}
          >
            TAB
          </button>

          <button
            class="toolbar-btn nav"
            onClick={() => this.handleKeyClick(KeyCodes.ARROW_UP, props)}
          >
            ↑
          </button>
          <button
            class="toolbar-btn nav"
            onClick={() => this.handleKeyClick(KeyCodes.ARROW_DOWN, props)}
          >
            ↓
          </button>
          <button
            class="toolbar-btn nav"
            onClick={() => this.handleKeyClick(KeyCodes.ARROW_LEFT, props)}
          >
            ←
          </button>
          <button
            class="toolbar-btn nav"
            onClick={() => this.handleKeyClick(KeyCodes.ARROW_RIGHT, props)}
          >
            →
          </button>

          <button
            class="toolbar-btn sym"
            onClick={() => this.handleKeyClick('|', props)}
          >
            |
          </button>
          <button
            class="toolbar-btn sym"
            onClick={() => this.handleKeyClick('/', props)}
          >
            /
          </button>
          <button
            class="toolbar-btn sym"
            onClick={() => this.handleKeyClick('-', props)}
          >
            -
          </button>
          <button
            class="toolbar-btn sym"
            onClick={() => this.handleKeyClick('~', props)}
          >
            ~
          </button>
          <button
            class="toolbar-btn sym"
            onClick={() => this.handleKeyClick('$', props)}
          >
            $
          </button>

          {/* Quick Ctrl combos */}
          <button
            class="toolbar-btn ctrl-action"
            onClick={() => this.handleKeyClick(toCtrlCode('C'), props)}
          >
            ^C
          </button>
          <button
            class="toolbar-btn ctrl-action"
            onClick={() => this.handleKeyClick(toCtrlCode('D'), props)}
          >
            ^D
          </button>
          <button
            class="toolbar-btn ctrl-action"
            onClick={() => this.handleKeyClick(toCtrlCode('Z'), props)}
          >
            ^Z
          </button>
          <button
            class="toolbar-btn ctrl-action"
            onClick={() => this.handleKeyClick(toCtrlCode('L'), props)}
          >
            ^L
          </button>

          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onScroll(1)}
          >
            PgUp
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onScroll(-1)}
          >
            PgDn
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onFontSizeChange(-1)}
          >
            A-
          </button>
          <button
            class="toolbar-btn icon-btn"
            onClick={() => props?.onFontSizeChange(1)}
          >
            A+
          </button>
        </div>
      </div>
    )
  }
}

