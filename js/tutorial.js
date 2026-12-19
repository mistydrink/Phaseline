import { icon } from './icons.js'
import { calm } from './motion.js'

export function tutorial(root) {
  root.innerHTML = `<div class="home">
    <header><a class="brand" href="#/boards">${icon('logo',28)}Phaseline</a><a class="learn-link" href="#/boards">Back to boards</a></header>
    <main class="lesson">
      <h1 tabindex="-1">Tutorial</h1>
      <section><h2>01 &nbsp; Build a board</h2>
        <p>On Boards, choose <b>New board</b> and give it a name. Use <b>Image</b> (M) to add a map, or start with <b>Import</b> on the Boards screen. Use <b>Hand</b> (H) to pan and <b>Select</b> (V) to move objects.</p>
        <p>Choose <b>NATO symbols</b> (S), pick a unit and click the map to place it. Drag with <b>Arrow</b> (A) to mark a route. Use <b>Text</b> (T) to add a label.</p>
      </section>
      <section><h2>02 &nbsp; Animate a symbol</h2>
        <p>Try the example below. Select either phase to see its position, or play the movement. This example stays separate from your boards.</p>
        <div class="practice">
          <svg viewBox="0 0 480 144" role="img" aria-label="A blue unit moves from the lower left in Phase 1 to the upper right in Phase 2">
            <defs><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="1" fill="#383e43"/></pattern></defs>
            <rect width="480" height="144" fill="url(#dots)"/>
            <path d="M72 100 L408 44" stroke="var(--accent)" stroke-dasharray="5 5" stroke-width="2"/>
            <g fill="none" stroke="#888" stroke-dasharray="3 3"><rect x="52" y="87" width="40" height="26"/><rect x="388" y="31" width="40" height="26"/></g>
            <g fill="currentColor" text-anchor="middle" font-size="14"><text x="72" y="74">Start</text><text x="408" y="80">Finish</text></g>
            <g class="unit-demo" stroke="#80e0ff" stroke-width="2"><rect x="52" y="87" width="40" height="26" fill="#102833"/><path d="M52 87l40 26m0 -26L52 113"/></g>
          </svg>
          <div><button aria-pressed="true">Phase 1</button><button aria-pressed="false">Phase 2</button><button class="primary">${icon('play',16)}Play</button></div>
        </div>
        <ol>
          <li>Place the symbol in <b>Phase 1</b>. In StratSketch, open <b>Phases</b>. In Miro mode, use the phase strip.</li>
          <li>Choose <b>Add phase</b> (+). In Phase 2, drag the <b>same symbol</b> to its destination with Select. A second symbol would create a separate unit.</li>
          <li>Return to Phase 1 and press <b>Play</b>. Add more phases for turns. If a symbol disappears, check <b>Show in</b> and choose <b>This phase on</b> in its starting phase.</li>
        </ol>
        <p>With reduced motion enabled, playback steps between positions without gliding.</p>
      </section>
      <section><h2>03 &nbsp; Present and save</h2>
        <p>Open the Phaseline logo menu and choose <b>Present</b>. Step through phases with Previous and Next, or use Play. Choose <b>Export</b> from the board menu to save a copy. Use <b>Open file</b> on Boards to reopen a Phaseline file.</p>
      </section>
      <a class="learn-link" href="#/boards">Back to boards</a>
    </main></div>`
  const unit = root.querySelector('.unit-demo')
  const [start, finish, play] = root.querySelectorAll('.practice button')
  function show(end, animate = false) {
    unit.style.transition = animate && !calm.matches ? 'transform 1.4s ease-in-out' : 'none'
    unit.style.transform = end ? 'translate(336px,-56px)' : 'none'
    start.setAttribute('aria-pressed', String(!end))
    finish.setAttribute('aria-pressed', String(end))
  }
  start.onclick = () => show(false)
  finish.onclick = () => show(true)
  play.onclick = () => {
    show(false)
    unit.getBoundingClientRect()
    show(true, true)
  }
  root.querySelector('h1').focus()
}
