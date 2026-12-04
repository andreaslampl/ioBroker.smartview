// SmartView home button for the LattePanda (V1): button between D5 or A1 and GND (no resistor needed, internal pull-up;
// both pins are watched). Every press writes "TASTE" to the Arduino's USB serial port; the kiosk's smartview-taste then
// toggles: monitor on -> SmartView's black screen + monitor off; monitor off -> on again. A touch on the dark monitor
// also wakes it (the first touch switches nothing).
const int PINS[] = {5, A1};
const int NPINS = sizeof(PINS) / sizeof(PINS[0]);
const unsigned long DEBOUNCE_MS = 40;

bool stable = HIGH;  // debounced level (HIGH = not pressed)
bool raw = HIGH;
unsigned long rawAt = 0;

void setup() {
  for (int i = 0; i < NPINS; i++) pinMode(PINS[i], INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  bool now = HIGH;
  for (int i = 0; i < NPINS; i++) {
    if (digitalRead(PINS[i]) == LOW) now = LOW;
  }
  if (now != raw) {
    raw = now;
    rawAt = millis();
  }
  if (millis() - rawAt >= DEBOUNCE_MS && raw != stable) {
    stable = raw;
    if (stable == LOW) Serial.println("TASTE");
  }
}
