// Only for the simulated iPhone test, where the test tool can't see inside the app. Presses the app's own buttons to join LINK.
// run.sh copies this into the test copy of the app. It is never part of a real build.
addEventListener('load', () => setTimeout(() => {
  if (document.getElementById('home').hidden) return; // already in the party
  document.getElementById('go-join').click();
  document.getElementById('link').value = 'LINK';
  document.querySelector('#join-form .primary').click();
}, 4000));
