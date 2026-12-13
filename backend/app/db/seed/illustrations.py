"""Generate a product illustration (SVG) for every demo product.

    python -m app.db.seed.illustrations   # writes apps/web/public/products/*.svg

Each image is drawn in VocaMart's sticker style: the product in its own colour
with a thick ink outline, on its category's background colour. They're small
static files the web app serves itself, so pages need no external image host.
Real photos uploaded by admins (Cloudinary) replace them product by product.
"""

from pathlib import Path

from app.core.text import slugify
from app.db.seed.catalog_data import PRODUCTS

OUT = Path(__file__).resolve().parents[4] / "apps" / "web" / "public" / "products"

INK = "#16130f"
LIGHT = "#fbfaf7"
SCREEN = "#dce6ff"
GLASS = "#e8f4ff"

COLORS = {
    "black": "#2d2925", "white": "#fbfaf7", "blue": "#3d6fd8", "red": "#e0483e", "green": "#3f9e5c",
    "grey": "#9b958d", "pink": "#f28db5", "brown": "#8b5a35", "navy": "#26406f", "beige": "#e7d4b0",
    "silver": "#c8ccd2", "yellow": "#ffcf3d",
}
DEFAULT_COLOR = {
    "lipstick": "#d8324a", "jar": "#2c5aa0", "tube": "#3f9e5c", "shampoo": "#7aa7e0", "perfume": "#5b3fd0",
    "hairdryer": "#f28db5", "mug": GLASS,
}
BACKGROUNDS = {
    "clothing": "#c4ecd5", "shoes": "#ffd5c4", "electronics": "#cfe0ff",
    "home-kitchen": "#ffe7ad", "beauty": "#f3d5ee", "bags-accessories": "#e2efc6",
}


def shade(hex_color: str, amount: float) -> str:
    """Lighten (amount > 0) or darken (amount < 0) a colour."""
    r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
    target = 255 if amount > 0 else 0
    a = abs(amount)
    return "#" + "".join(f"{round(c + (target - c) * a):02x}" for c in (r, g, b))


def _s(fill: str) -> str:
    return f'fill="{fill}" stroke="{INK}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"'


def line(d: str, color: str = INK, width: int = 8) -> str:
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>'


def draw(kind: str, f: str) -> str:
    """The product drawing, centred on (400, 300), filled with colour f."""
    dark, light = shade(f, -0.25), shade(f, 0.35)
    shapes: dict[str, str] = {
        "laptop": f'<rect x="215" y="115" width="370" height="250" rx="20" {_s(f)}/>'
                  f'<rect x="242" y="142" width="316" height="196" rx="8" {_s(SCREEN)}/>'
                  + line("M270 300 L340 230 L380 270 L430 210 L520 300", "#9db5f0", 10)
                  + f'<path d="M150 380 L650 380 L675 430 Q678 450 655 450 L145 450 Q122 450 125 430 Z" {_s(f)}/>'
                  f'<rect x="350" y="392" width="100" height="14" rx="7" fill="{dark}"/>',
        "phone": f'<rect x="295" y="80" width="210" height="430" rx="40" {_s(f)}/>'
                 f'<rect x="318" y="125" width="164" height="340" rx="16" {_s(SCREEN)}/>'
                 f'<circle cx="400" cy="103" r="8" fill="{INK}"/>'
                 + line("M345 190 H455 M345 230 H430 M345 270 H445", "#9db5f0", 12),
        "tablet": f'<rect x="200" y="110" width="400" height="320" rx="32" {_s(f)}/>'
                  f'<rect x="228" y="138" width="344" height="264" rx="12" {_s(SCREEN)}/>'
                  f'<circle cx="400" cy="270" r="40" fill="#9db5f0"/>',
        "headphones": line("M235 330 C230 120 570 120 565 330", INK, 40) + line("M235 330 C230 120 570 120 565 330", f, 24)
                      + f'<rect x="190" y="290" width="95" height="160" rx="42" {_s(f)}/>'
                      f'<rect x="515" y="290" width="95" height="160" rx="42" {_s(f)}/>'
                      f'<rect x="250" y="315" width="40" height="110" rx="18" {_s(dark)}/>'
                      f'<rect x="510" y="315" width="40" height="110" rx="18" {_s(dark)}/>',
        "earbuds": f'<rect x="270" y="300" width="260" height="170" rx="80" {_s(LIGHT if f != LIGHT else "#e9e4da")}/>'
                   + line("M280 375 H520", INK, 6)
                   + f'<rect x="318" y="225" width="34" height="110" rx="17" {_s(f)}/><circle cx="335" cy="215" r="48" {_s(f)}/>'
                   f'<rect x="448" y="225" width="34" height="110" rx="17" {_s(f)}/><circle cx="465" cy="215" r="48" {_s(f)}/>',
        "speaker": f'<rect x="180" y="200" width="440" height="210" rx="105" {_s(f)}/>'
                   f'<circle cx="300" cy="305" r="62" {_s(dark)}/><circle cx="500" cy="305" r="62" {_s(dark)}/>'
                   f'<circle cx="300" cy="305" r="22" fill="{light}"/><circle cx="500" cy="305" r="22" fill="{light}"/>'
                   f'<rect x="370" y="180" width="60" height="24" rx="12" {_s(light)}/>',
        "smartwatch": f'<rect x="345" y="70" width="110" height="460" rx="26" {_s(f)}/>'
                      f'<rect x="290" y="180" width="220" height="240" rx="60" {_s(INK)}/>'
                      f'<rect x="315" y="205" width="170" height="190" rx="42" fill="#2f4a8a"/>'
                      '<text x="400" y="315" text-anchor="middle" font-family="Arial, sans-serif" font-size="56" '
                      'font-weight="700" fill="#ffffff">10:09</text>',
        "watch": f'<rect x="350" y="70" width="100" height="460" rx="22" {_s(f)}/>'
                 f'<circle cx="400" cy="300" r="125" {_s(shade(f, -0.1))}/><circle cx="400" cy="300" r="100" {_s(LIGHT)}/>'
                 + line("M400 300 L400 230 M400 300 L455 320", INK, 10)
                 + f'<circle cx="400" cy="300" r="10" fill="{INK}"/>',
        "powerbank": f'<rect x="265" y="120" width="270" height="360" rx="34" {_s(f)}/>'
                     + "".join(f'<circle cx="{350 + i * 33}" cy="420" r="9" fill="#6fe08a"/>' for i in range(4))
                     + f'<rect x="355" y="150" width="90" height="20" rx="10" fill="{dark}"/>',
        "mouse": f'<ellipse cx="400" cy="310" rx="125" ry="185" {_s(f)}/>'
                 + line("M400 125 L400 265 M275 265 Q400 285 525 265", INK, 7)
                 + f'<rect x="386" y="170" width="28" height="56" rx="14" {_s(dark)}/>',
        "tshirt": f'<path d="M300 140 L240 160 L160 250 L225 310 L270 275 L270 480 L530 480 L530 275 L575 310 L640 250 L560 160 L500 140 Q400 210 300 140 Z" {_s(f)}/>'
                  + line("M300 140 Q400 210 500 140", INK, 8),
        "shirt": f'<path d="M300 135 L230 160 L165 450 L240 462 L285 300 L285 490 L515 490 L515 300 L560 462 L635 450 L570 160 L500 135 L400 190 Z" {_s(f)}/>'
                 f'<path d="M300 135 L400 190 L360 235 Z" {_s(light)}/><path d="M500 135 L400 190 L440 235 Z" {_s(light)}/>'
                 + line("M400 200 V480", INK, 6)
                 + "".join(f'<circle cx="400" cy="{y}" r="8" fill="{INK}"/>' for y in (260, 320, 380, 440)),
        "hoodie": f'<path d="M300 150 L230 175 L165 460 L245 470 L285 310 L285 490 L515 490 L515 310 L555 470 L635 460 L570 175 L500 150 Z" {_s(f)}/>'
                  f'<path d="M310 150 Q300 70 400 65 Q500 70 490 150 Q400 215 310 150 Z" {_s(dark)}/>'
                  f'<path d="M335 380 H465 L480 450 H320 Z" {_s(dark)}/>'
                  + line("M380 200 L375 270 M420 200 L425 270", INK, 6),
        "sweater": f'<path d="M300 150 L230 175 L165 460 L245 470 L285 310 L285 490 L515 490 L515 310 L555 470 L635 460 L570 175 L500 150 Q400 215 300 150 Z" {_s(f)}/>'
                   + line("M300 150 Q400 215 500 150", INK, 14) + line("M285 465 H515 M180 440 L240 450 M560 450 L620 440", dark, 14)
                   + "".join(line(f"M{x} 270 L{x + 15} 290 L{x + 30} 270", light, 6) for x in range(305, 500, 45)),
        "jacket": f'<path d="M300 140 L230 165 L165 460 L245 470 L285 310 L285 490 L515 490 L515 310 L555 470 L635 460 L570 165 L500 140 L400 175 Z" {_s(f)}/>'
                  f'<path d="M300 140 L400 175 L360 260 L320 200 Z" {_s(dark)}/><path d="M500 140 L400 175 L440 260 L480 200 Z" {_s(dark)}/>'
                  + line("M400 180 V485", INK, 6)
                  + f'<rect x="305" y="300" width="70" height="55" rx="8" {_s(dark)}/><rect x="425" y="300" width="70" height="55" rx="8" {_s(dark)}/>',
        "kurta": f'<path d="M320 120 L250 145 L195 330 L255 345 L290 250 L275 500 L525 500 L510 250 L545 345 L605 330 L550 145 L480 120 Q400 175 320 120 Z" {_s(f)}/>'
                 + line("M400 160 V260", INK, 6)
                 + "".join(f'<circle cx="{cx}" cy="{cy}" r="14" fill="{light}" stroke="{INK}" stroke-width="5"/>'
                           for cx, cy in ((340, 330), (400, 400), (460, 330), (350, 450), (450, 455))),
        "dress": f'<path d="M335 110 L355 110 L370 175 L430 175 L445 110 L465 110 L485 240 L610 490 L190 490 L315 240 Z" {_s(f)}/>'
                 + line("M315 240 Q400 270 485 240", INK, 8)
                 + line("M260 440 Q300 420 340 445 Q380 470 420 445 Q460 420 500 445 Q540 470 570 450", light, 8),
        "pants": f'<path d="M275 105 L525 105 L548 490 L430 490 L400 235 L370 490 L252 490 Z" {_s(f)}/>'
                 + line("M275 145 H525", INK, 8) + line("M400 145 V235", INK, 6)
                 + line("M300 160 Q330 200 320 230 M500 160 Q470 200 480 230", light, 6),
        "jeans": f'<path d="M275 105 L525 105 L548 490 L430 490 L400 235 L370 490 L252 490 Z" {_s(f)}/>'
                 + line("M275 145 H525", INK, 8) + line("M400 145 V235", INK, 6)
                 + line("M290 160 Q330 210 365 175 M510 160 Q470 210 435 175", "#f2c14e", 6)
                 + line("M270 480 H370 M430 480 H530", dark, 10),
        "sneaker": f'<path d="M145 385 Q150 255 255 245 L375 235 Q425 305 525 300 L625 318 Q668 330 666 385 Z" {_s(f)}/>'
                   f'<rect x="135" y="378" width="545" height="48" rx="22" {_s(LIGHT if f != LIGHT else "#e9e4da")}/>'
                   + line("M300 255 L335 300 M335 248 L370 292 M260 262 L290 305", INK, 7)
                   + line("M450 360 Q540 345 610 360", dark, 10),
        "formal": f'<path d="M160 390 Q175 290 300 282 L420 276 Q520 292 635 336 Q668 352 662 392 Z" {_s(f)}/>'
                  f'<path d="M150 388 L670 388 L668 418 L150 418 Z" {_s(INK)}/>'
                  + line("M330 290 Q370 310 410 292", light, 8) + line("M470 320 Q550 330 610 352", light, 6),
        "boot": f'<path d="M215 125 L390 125 L390 315 Q520 312 605 345 Q648 362 645 412 L215 412 Z" {_s(f)}/>'
                f'<rect x="205" y="405" width="452" height="46" rx="16" {_s(INK)}/>'
                + line("M300 160 H370 M300 205 H370 M300 250 H370 M300 295 H370", light, 8)
                + line("M215 165 H260", dark, 10),
        "sandal": f'<path d="M160 400 Q150 345 250 340 L590 330 Q665 335 662 385 Q660 425 590 425 L230 430 Q165 430 160 400 Z" {_s(dark)}/>'
                  + line("M300 345 Q330 250 390 250 Q440 250 470 340", INK, 34) + line("M300 345 Q330 250 390 250 Q440 250 470 340", f, 20)
                  + line("M510 338 Q540 290 590 300", INK, 30) + line("M510 338 Q540 290 590 300", f, 16),
        "bottle": f'<rect x="345" y="70" width="110" height="60" rx="12" {_s(dark)}/>'
                  f'<rect x="318" y="125" width="164" height="380" rx="56" {_s(f)}/>'
                  f'<rect x="318" y="250" width="164" height="70" fill="{dark}" stroke="{INK}" stroke-width="8"/>'
                  + line("M350 170 V230 M350 350 V460", "#ffffff", 10),
        "pan": f'<rect x="505" y="285" width="235" height="46" rx="23" {_s(INK)}/>'
               f'<circle cx="320" cy="310" r="185" {_s(f)}/><circle cx="320" cy="310" r="150" fill="{light}" stroke="{INK}" stroke-width="5"/>'
               + line("M230 250 Q260 210 310 200", "#ffffff", 10),
        "cooker": f'<rect x="215" y="215" width="350" height="245" rx="60" {_s(f)}/>'
                  f'<path d="M205 220 Q390 150 575 220 Z" {_s(shade(f, -0.15))}/>'
                  f'<rect x="355" y="135" width="50" height="45" rx="10" {_s(INK)}/>'
                  f'<rect x="545" y="190" width="210" height="44" rx="22" {_s(INK)}/>'
                  + line("M255 280 V410", "#ffffff", 10),
        "mixer": f'<path d="M318 95 L482 95 L465 330 L335 330 Z" fill="{GLASS}" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>'
                 f'<rect x="305" y="75" width="190" height="34" rx="12" {_s(INK)}/>'
                 f'<path d="M348 250 L452 250 L446 320 L354 320 Z" fill="#f2a25c"/>'
                 f'<rect x="280" y="325" width="240" height="175" rx="34" {_s(f)}/>'
                 f'<circle cx="400" cy="415" r="34" {_s(shade(f, -0.2))}/>',
        "kettle": f'<path d="M270 470 L295 225 Q400 160 505 225 L530 470 Z" {_s(f)}/>'
                  f'<path d="M505 250 Q600 250 590 350 Q585 410 528 420" fill="none" stroke="{INK}" stroke-width="30" stroke-linecap="round"/>'
                  f'<path d="M285 260 L200 200 L215 185 L295 230 Z" {_s(f)}/>'
                  f'<rect x="250" y="460" width="300" height="40" rx="14" {_s(INK)}/>'
                  f'<rect x="372" y="160" width="56" height="30" rx="10" {_s(INK)}/>'
                  + line("M320 290 V420", "#ffffff", 10),
        "lamp": f'<path d="M420 200 L600 420 L420 420 Z" fill="#fff3b0" opacity=".8"/>'
                f'<ellipse cx="300" cy="470" rx="120" ry="30" {_s(f)}/>'
                + line("M300 460 L270 300 L420 190", INK, 16)
                + f'<path d="M380 140 L470 120 L520 230 L420 260 Z" {_s(f)}/><circle cx="270" cy="300" r="16" fill="{INK}"/>',
        "mug": f'<path d="M500 250 Q590 250 590 330 Q590 410 500 410" fill="none" stroke="{INK}" stroke-width="26"/>'
               f'<rect x="270" y="180" width="240" height="300" rx="34" {_s(GLASS)}/>'
               f'<rect x="282" y="260" width="216" height="208" rx="26" fill="#8b5a35"/>'
               + line("M350 150 Q330 120 355 95 M410 150 Q390 120 415 95", "#9b958d", 7),
        "lunchbox": f'<rect x="225" y="245" width="350" height="215" rx="44" {_s(f)}/>'
                    f'<rect x="210" y="210" width="380" height="62" rx="28" {_s(shade(f, -0.2))}/>'
                    f'<rect x="230" y="245" width="38" height="60" rx="10" {_s(LIGHT)}/><rect x="532" y="245" width="38" height="60" rx="10" {_s(LIGHT)}/>',
        "lipstick": f'<path d="M355 300 L355 175 Q355 150 445 120 L445 300 Z" {_s(f)}/>'
                    f'<rect x="335" y="290" width="130" height="70" rx="10" {_s("#e8c46a")}/>'
                    f'<rect x="325" y="350" width="150" height="150" rx="14" {_s(INK)}/>',
        "jar": f'<rect x="250" y="195" width="300" height="80" rx="24" {_s(f)}/>'
               f'<rect x="262" y="265" width="276" height="200" rx="44" {_s(LIGHT)}/>'
               f'<rect x="300" y="320" width="200" height="90" rx="14" fill="{f}" opacity=".85"/>',
        "tube": f'<path d="M300 110 L500 110 L470 430 L330 430 Z" {_s(f)}/>'
                f'<rect x="295" y="95" width="210" height="34" rx="6" {_s(shade(f, -0.25))}/>'
                f'<rect x="340" y="425" width="120" height="75" rx="14" {_s(LIGHT)}/>'
                f'<rect x="345" y="220" width="110" height="120" rx="12" fill="{LIGHT}" opacity=".85"/>',
        "shampoo": f'<rect x="300" y="190" width="200" height="310" rx="50" {_s(f)}/>'
                   f'<rect x="370" y="120" width="60" height="75" rx="8" {_s(INK)}/>'
                   + line("M400 125 V95 H470", INK, 22)
                   + f'<rect x="335" y="285" width="130" height="130" rx="18" fill="{LIGHT}" opacity=".9"/>',
        "perfume": f'<rect x="270" y="210" width="260" height="280" rx="40" {_s(shade(f, 0.15))}/>'
                   f'<rect x="300" y="240" width="200" height="220" rx="28" fill="{f}" opacity=".7"/>'
                   f'<rect x="365" y="160" width="70" height="55" rx="8" {_s("#e8c46a")}/>'
                   f'<rect x="345" y="105" width="110" height="60" rx="16" {_s(INK)}/>',
        "hairdryer": f'<rect x="325" y="290" width="80" height="210" rx="30" {_s(shade(f, -0.15))}/>'
                     f'<circle cx="320" cy="240" r="115" {_s(f)}/><circle cx="320" cy="240" r="50" fill="{shade(f, -0.25)}"/>'
                     f'<path d="M395 175 L620 195 L620 285 L395 305 Z" {_s(f)}/>',
        "backpack": f'<path d="M335 135 Q335 80 400 80 Q465 80 465 135" fill="none" stroke="{INK}" stroke-width="22"/>'
                    f'<rect x="250" y="130" width="300" height="370" rx="80" {_s(f)}/>'
                    f'<rect x="295" y="320" width="210" height="150" rx="32" {_s(shade(f, 0.2))}/>'
                    + line("M300 345 H500", INK, 6)
                    + f'<rect x="385" y="330" width="30" height="20" rx="4" fill="{INK}"/>',
        "handbag": f'<path d="M310 250 Q310 120 400 120 Q490 120 490 250" fill="none" stroke="{INK}" stroke-width="26"/>'
                   f'<path d="M215 245 L585 245 L625 470 Q628 490 605 490 L195 490 Q172 490 175 470 Z" {_s(f)}/>'
                   f'<path d="M215 245 L585 245 L560 320 L240 320 Z" {_s(shade(f, -0.15))}/>'
                   f'<rect x="375" y="305" width="50" height="38" rx="8" {_s("#e8c46a")}/>',
        "wallet": f'<rect x="200" y="190" width="400" height="250" rx="28" {_s(f)}/>'
                  f'<path d="M200 230 L600 230 L600 330 L430 330 Q400 330 400 300 L400 260 L200 260 Z" {_s(shade(f, -0.15))}/>'
                  f'<circle cx="560" cy="295" r="16" {_s("#e8c46a")}/>'
                  + line("M235 380 H360", shade(f, 0.3), 8),
        "sunglasses": line("M140 250 L230 235 M660 250 L570 235", INK, 14)
                      + f'<rect x="215" y="225" width="165" height="130" rx="50" {_s(f)}/>'
                      f'<rect x="420" y="225" width="165" height="130" rx="50" {_s(f)}/>'
                      + line("M380 260 Q400 240 420 260", INK, 12)
                      + f'<rect x="230" y="240" width="135" height="100" rx="40" fill="#1d2b44"/><rect x="435" y="240" width="135" height="100" rx="40" fill="#1d2b44"/>'
                      + line("M255 270 L290 250 M460 270 L495 250", "#ffffff", 8),
        "belt": f'<path d="M140 330 Q400 230 660 330 L660 380 Q400 280 140 380 Z" {_s(f)}/>'
                f'<rect x="330" y="250" width="140" height="120" rx="14" fill="none" stroke="#e8c46a" stroke-width="22"/>'
                f'<rect x="330" y="250" width="140" height="120" rx="14" fill="none" stroke="{INK}" stroke-width="6"/>'
                + line("M400 255 V365", INK, 10)
                + "".join(f'<circle cx="{x}" cy="{350 - abs(x - 400) * 0.18}" r="6" fill="{INK}"/>' for x in (540, 580, 620)),
        "cap": f'<path d="M520 370 Q690 360 690 420 Q690 440 600 440 L470 420 Z" {_s(shade(f, -0.15))}/>'
               f'<path d="M205 390 Q205 165 410 165 Q600 165 600 390 Z" {_s(f)}/>'
               + line("M410 168 Q350 270 360 388 M410 168 Q480 270 470 388", shade(f, -0.3), 6)
               + f'<circle cx="410" cy="165" r="16" {_s(shade(f, -0.15))}/>',
    }
    return shapes[kind]


def svg(kind: str, color: str, background: str, title: str) -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img">'
        f"<title>{title}</title>"
        '<defs><pattern id="d" width="28" height="28" patternUnits="userSpaceOnUse">'
        f'<circle cx="3" cy="3" r="2.4" fill="{INK}" opacity=".12"/></pattern></defs>'
        f'<rect width="800" height="600" fill="{background}"/><rect width="800" height="600" fill="url(#d)"/>'
        '<circle cx="400" cy="300" r="235" fill="#ffffff" opacity=".55"/>'
        f'<ellipse cx="400" cy="535" rx="250" ry="22" fill="{INK}" opacity=".12"/>'
        f"{draw(kind, color)}</svg>"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for category, name, kind, _price, _stock, attrs, _desc in PRODUCTS:
        color = COLORS.get(attrs.get("color", ""), DEFAULT_COLOR.get(kind, "#5b3fd0"))
        title = name.replace("&", "&amp;").replace("'", "&#39;")
        (OUT / f"{slugify(name)}.svg").write_text(svg(kind, color, BACKGROUNDS[category], title), encoding="utf-8")
    print(f"Wrote {len(PRODUCTS)} illustrations to {OUT}")


if __name__ == "__main__":
    main()
