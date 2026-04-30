/* idealista-like pre-rendered pin tiles. Dots get larger and more saturated
   the closer you zoom. Colour is the signature idealista lime. */

#listings {
  marker-allow-overlap: true;
  marker-ignore-placement: true;
  marker-type: ellipse;
  marker-fill: #bfff00;
  marker-line-color: #4a4a4a;
  marker-line-width: 0.6;
  marker-fill-opacity: 0.85;

  [zoom <= 5] {
    marker-width: 3;
    marker-height: 3;
    marker-line-width: 0.3;
    marker-fill-opacity: 0.55;
  }
  [zoom = 6] {
    marker-width: 4;
    marker-height: 4;
    marker-line-width: 0.4;
    marker-fill-opacity: 0.6;
  }
  [zoom = 7] {
    marker-width: 5;
    marker-height: 5;
    marker-fill-opacity: 0.65;
  }
  [zoom = 8] {
    marker-width: 6;
    marker-height: 6;
    marker-fill-opacity: 0.7;
  }
  [zoom = 9] {
    marker-width: 7;
    marker-height: 7;
    marker-fill-opacity: 0.75;
  }
  [zoom = 10] {
    marker-width: 8;
    marker-height: 8;
  }
  [zoom = 11] {
    marker-width: 9;
    marker-height: 9;
  }
  [zoom = 12] {
    marker-width: 10;
    marker-height: 10;
  }
  [zoom >= 13] {
    marker-width: 11;
    marker-height: 11;
  }
}
