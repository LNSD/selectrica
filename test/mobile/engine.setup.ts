// The phone's engine, Hermes, has no `toSorted`, and Node does: a screen that calls it passes here and crashes on a
// phone. Taken away, it fails here too.
Reflect.deleteProperty(Array.prototype, 'toSorted');
