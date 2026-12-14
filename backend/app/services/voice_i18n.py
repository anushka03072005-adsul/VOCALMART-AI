"""What the voice assistant says, in English, Hindi and Marathi.

The browser turns Hindi and Marathi speech into the English command words the
rest of the voice service understands; replies are written here in the
shopper's language. Product names and descriptions stay as they are in the
catalog (mostly English); Hindi and Marathi voices read them out fine.
"""

from decimal import Decimal

LANGS = ("en", "hi", "mr")


def lang_or_default(lang: str | None) -> str:
    return lang if lang in LANGS else "en"


def price(amount: Decimal | float | int, lang: str = "en") -> str:
    whole = int(Decimal(amount))
    unit = {"en": "rupees", "hi": "रुपये", "mr": "रुपये"}[lang_or_default(lang)]
    return f"{whole:,} {unit}"


MESSAGES: dict[str, dict[str, str]] = {
    "help": {
        "en": "You can say things like: show me phones under 20000, find running shoes, add this to my cart, "
        "what's in my cart, read the description, checkout, or my orders.",
        "hi": "आप ऐसे बोल सकते हैं: बीस हज़ार से कम के फ़ोन दिखाओ, जूते दिखाओ, इसे कार्ट में डालो, "
        "मेरे कार्ट में क्या है, इसके बारे में बताओ, ऑर्डर करो, या मेरे ऑर्डर।",
        "mr": "तुम्ही असे बोलू शकता: वीस हजारांच्या आतले फोन दाखवा, बूट दाखवा, हे कार्टमध्ये टाका, "
        "माझ्या कार्टमध्ये काय आहे, याबद्दल सांगा, ऑर्डर करा, किंवा माझे ऑर्डर.",
    },
    "not_understood": {
        "en": "Sorry, I didn't understand that. {help}",
        "hi": "माफ़ कीजिए, मैं समझ नहीं पाया। {help}",
        "mr": "माफ करा, मला समजले नाही. {help}",
    },
    "go_home": {"en": "Going to the home page.", "hi": "होम पेज खोल रहा हूँ।", "mr": "होम पेज उघडत आहे."},
    "found": {
        "en": "Found {count} {results} for {what}",
        "hi": "{what} के {count} नतीजे मिले",
        "mr": "{what} चे {count} निकाल मिळाले",
    },
    "under": {"en": "under {price}", "hi": "{price} से कम", "mr": "{price} च्या आत"},
    "over": {"en": "over {price}", "hi": "{price} से ज़्यादा", "mr": "{price} पेक्षा जास्त"},
    "none_in_budget": {
        "en": "I don't have any {what} under {price}. The cheapest I have is {name} at {cheapest}. "
        "Here are the lowest priced ones.",
        "hi": "{price} से कम में {what} नहीं है। सबसे सस्ता {name} है, {cheapest} का। ये रहे सबसे सस्ते वाले।",
        "mr": "{price} च्या आत {what} उपलब्ध नाही. सर्वात स्वस्त {name} आहे, {cheapest} ला. हे आहेत सर्वात स्वस्त.",
    },
    "corrected": {
        "en": "I didn't find {heard}, so here are results for {fixed}.",
        "hi": "{heard} नहीं मिला, इसलिए {fixed} के नतीजे बता रहा हूँ।",
        "mr": "{heard} सापडले नाही, म्हणून {fixed} चे निकाल सांगत आहे.",
    },
    "pick_number": {
        "en": "Say a number to hear about one.",
        "hi": "किसी के बारे में सुनने के लिए उसका नंबर बोलिए।",
        "mr": "एखाद्याबद्दल ऐकण्यासाठी त्याचा नंबर सांगा.",
    },
    "pick_number_more": {
        "en": "Say a number to hear about one, or say next for more.",
        "hi": "किसी के बारे में सुनने के लिए नंबर बोलिए, या और सुनने के लिए अगला बोलिए।",
        "mr": "एखाद्याबद्दल ऐकण्यासाठी नंबर सांगा, किंवा आणखी ऐकण्यासाठी पुढचा म्हणा.",
    },
    "open_product_first": {
        "en": "Open a product first, then ask me to read its description.",
        "hi": "पहले कोई प्रोडक्ट खोलिए, फिर मुझसे उसके बारे में पूछिए।",
        "mr": "आधी एखादे प्रॉडक्ट उघडा, मग मला त्याबद्दल विचारा.",
    },
    "sign_in_first": {
        "en": "Please sign in first. Taking you to the sign in page.",
        "hi": "पहले साइन इन कीजिए। साइन इन पेज खोल रहा हूँ।",
        "mr": "आधी साइन इन करा. साइन इन पेज उघडत आहे.",
    },
    "which_product": {
        "en": "Which product? Open a product page or say its name, like add iPhone 13 Pro to my cart.",
        "hi": "कौन सा प्रोडक्ट? प्रोडक्ट पेज खोलिए या उसका नाम बोलिए।",
        "mr": "कोणते प्रॉडक्ट? प्रॉडक्ट पेज उघडा किंवा त्याचे नाव सांगा.",
    },
    "added": {
        "en": "Added {qty} {name} to your cart. You have {count} {items}, totalling {total}.",
        "hi": "{qty} {name} कार्ट में डाल दिया। कार्ट में अब {count} चीज़ें हैं, कुल {total}।",
        "mr": "{qty} {name} कार्टमध्ये टाकले. कार्टमध्ये आता {count} वस्तू आहेत, एकूण {total}.",
    },
    "add_failed": {
        "en": "I couldn't add {name}. {error}.",
        "hi": "{name} नहीं डाल पाया। {error}।",
        "mr": "{name} टाकता आले नाही. {error}.",
    },
    "not_in_cart": {
        "en": "I couldn't find that item in your cart.",
        "hi": "वो चीज़ आपके कार्ट में नहीं मिली।",
        "mr": "ती वस्तू तुमच्या कार्टमध्ये सापडली नाही.",
    },
    "removed": {
        "en": "Removed {name}. Your cart total is now {total}.",
        "hi": "{name} हटा दिया। अब कार्ट का कुल {total} है।",
        "mr": "{name} काढले. आता कार्टचे एकूण {total} आहे.",
    },
    "cart_empty": {
        "en": "Your cart is empty.",
        "hi": "आपका कार्ट खाली है।",
        "mr": "तुमचे कार्ट रिकामे आहे.",
    },
    "cart_has": {
        "en": "Your cart has {items}. The total is {total}.",
        "hi": "आपके कार्ट में {items} है। कुल {total}।",
        "mr": "तुमच्या कार्टमध्ये {items} आहे. एकूण {total}.",
    },
    "nothing_to_checkout": {
        "en": "Your cart is empty, so there's nothing to check out yet.",
        "hi": "आपका कार्ट खाली है, इसलिए अभी ऑर्डर करने को कुछ नहीं है।",
        "mr": "तुमचे कार्ट रिकामे आहे, त्यामुळे ऑर्डर करण्यासाठी काही नाही.",
    },
    "to_checkout": {
        "en": "Going to checkout. Your total is {total}.",
        "hi": "चेकआउट पर ले जा रहा हूँ। कुल {total}।",
        "mr": "चेकआउटला घेऊन जात आहे. एकूण {total}.",
    },
    "orders": {"en": "Opening your orders.", "hi": "आपके ऑर्डर खोल रहा हूँ।", "mr": "तुमचे ऑर्डर उघडत आहे."},
    # Product descriptions.
    "desc_price": {"en": "Price: {price}.", "hi": "कीमत: {price}।", "mr": "किंमत: {price}."},
    "desc_discount": {
        "en": "That's {off} percent off the usual {mrp}.",
        "hi": "यह असली कीमत {mrp} से {off} प्रतिशत कम है।",
        "mr": "मूळ किंमत {mrp} पेक्षा {off} टक्के कमी आहे.",
    },
    "desc_rating": {
        "en": "Rated {rating} out of 5.",
        "hi": "5 में से {rating} रेटिंग।",
        "mr": "5 पैकी {rating} रेटिंग.",
    },
    "in_stock": {"en": "In stock.", "hi": "स्टॉक में है।", "mr": "स्टॉकमध्ये आहे."},
    "few_left": {"en": "Only {n} left.", "hi": "सिर्फ़ {n} बचे हैं।", "mr": "फक्त {n} शिल्लक आहेत."},
    "out_of_stock": {"en": "Out of stock.", "hi": "स्टॉक में नहीं है।", "mr": "स्टॉकमध्ये नाही."},
}


def t(key: str, lang: str = "en", **values) -> str:
    text = MESSAGES[key][lang_or_default(lang)]
    return text.format(**values) if values else text


def count_word(n: int, word: str, lang: str = "en") -> str:
    """'result'/'results' in English; Hindi and Marathi sentences don't need it."""
    if lang_or_default(lang) != "en":
        return ""
    return word if n == 1 else f"{word}s"
