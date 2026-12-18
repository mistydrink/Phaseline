export const editorShell = ({ chat, presenter }) => `
  <main class="stage"></main>
  <header class="bar"></header>
  <div class="share"></div>
  <nav class="dock" aria-label="Drawing tools">
    <div class="tools"></div><div class="paint" hidden></div><h2 class="name" hidden></h2>
  </nav>
  <div class="ctx empty" hidden></div>
  <div class="zoom"></div>
  <aside class="rail">
    <div class="phases"></div>
    <div class="drawer">
      <div class="tabs"></div>
      <div class="plan" hidden></div>
      <div class="chat" hidden>${chat}</div>
      <div class="adjust" hidden></div>
      <ul class="layers" hidden></ul>
      <div class="users"></div>
    </div>
  </aside>
  <div class="invite" hidden></div>
  <div class="presenter" hidden>${presenter}</div>
  <div class="toast" role="status"></div>
  <input class="file" type="file" accept="image/*" hidden>`
