"""Synthetic training data for the voice intent classifier.

Commands are generated from templates with slot fillers, plus optional
politeness prefixes/suffixes, so the model sees many phrasings of each intent.
"""

import random

INTENTS = [
    "search",
    "add_to_cart",
    "remove_from_cart",
    "view_cart",
    "checkout",
    "read_description",
    "view_orders",
    "go_home",
    "help",
]

PRODUCTS = [
    "running shoes", "nike shoes", "sneakers", "a t-shirt", "cotton t shirt", "black t-shirt",
    "a laptop", "lenovo laptop", "gaming laptop", "a smartphone", "samsung phone", "phone",
    "headphones", "a jacket", "jeans", "leather shoes", "white shirt", "red dress",
    "a watch", "earbuds", "charger", "blue hoodie", "socks", "a tablet", "backpack",
]
CATEGORIES = ["clothing", "shoes", "electronics", "footwear", "clothes", "gadgets", "phones", "laptops"]
PRICES = ["500", "1000", "2,000", "3000", "5k", "10000", "30,000", "fifty thousand", "1500", "20k"]
QTYS = ["one", "two", "three", "2", "3", "4", "a couple of", "five"]

TEMPLATES: dict[str, list[str]] = {
    "search": [
        "search for {product}", "find {product}", "show me {product}", "i want {product}",
        "i am looking for {product}", "looking for {product}", "do you have {product}",
        "show {category}", "show me {category}", "browse {category}", "open {category}",
        "find {product} under {price}", "show me {category} under {price} rupees",
        "{product} below {price}", "search {category} between {price} and {price}",
        "find {product} cheaper than {price}", "{product}", "show me some {product}",
        "i need {product}", "get me a list of {product}", "show me {category} above {price}",
        "what {category} do you have", "any {product} in stock", "look up {product}",
        "find black {product}", "show me {product} in size m", "list {category}",
        "show me {product} from samsung", "can i see {category}",
    ],
    "add_to_cart": [
        "add this to my cart", "add to cart", "add it to the cart", "put this in my cart",
        "buy this", "i'll take it", "add {qty} of these", "add {qty} to cart",
        "add {product} to my cart", "put {product} in the cart", "buy {qty} {product}",
        "add {qty} {product} to cart", "i want to buy this", "purchase this",
        "add this item", "add one more", "add another one", "i'd like to buy this one",
        "put it in my basket", "add this product to the basket", "get this for me",
        "buy it", "add {product}", "order this", "add {qty} of this to my bag",
    ],
    "remove_from_cart": [
        "remove this from my cart", "remove {product} from cart", "delete {product} from my cart",
        "take {product} out of the cart", "remove it", "i don't want this anymore",
        "remove the item", "delete this item from the basket", "take it out of my cart",
        "remove {product}", "get rid of {product} in my cart", "clear {product} from my bag",
        "drop {product} from my cart", "cancel this item in my cart",
    ],
    "view_cart": [
        "what's in my cart", "what is in my cart", "show my cart", "open cart", "go to cart",
        "view cart", "show me my basket", "how many items are in my cart", "read my cart",
        "cart", "my cart please", "what did i add", "check my cart", "open my bag",
        "how much is my cart", "what's my cart total", "show the shopping cart",
    ],
    "checkout": [
        "checkout", "go to checkout", "check out", "i want to pay", "proceed to checkout",
        "place my order", "place order", "pay now", "let's pay", "i'm ready to pay",
        "complete my purchase", "buy everything in my cart", "finish my order",
        "take me to payment", "make the payment", "confirm my order",
    ],
    "read_description": [
        "read the description", "read this product", "tell me about this product",
        "describe this", "what is this", "describe this product", "read it to me",
        "tell me more", "more details", "what are the details", "read the product details",
        "how much does this cost", "what's the price of this", "is this in stock",
        "what color is it", "tell me about it", "give me the details", "read out the specs",
        "what are the specifications",
    ],
    "view_orders": [
        "show my orders", "my orders", "where is my order", "order history", "track my order",
        "what did i order", "show me my past orders", "open my orders", "check order status",
        "did my order ship", "go to my orders", "show previous purchases", "list my orders",
    ],
    "go_home": [
        "go home", "home page", "take me home", "go to the home page", "back to home",
        "main page", "start over", "open the homepage", "go to the start", "home",
    ],
    "help": [
        "help", "what can i say", "what can you do", "how does this work", "help me",
        "what are the commands", "i need help", "how do i use voice", "list commands",
        "what options do i have", "what should i say", "how do i shop with voice",
    ],
}

PREFIXES = ["", "", "", "please ", "can you ", "could you ", "hey vocamart ", "ok ", "i want to ", "um "]
SUFFIXES = ["", "", "", " please", " now", " for me", " thanks"]


def _fill(template: str, rng: random.Random) -> str:
    out = template
    while "{" in out:
        out = (
            out.replace("{product}", rng.choice(PRODUCTS), 1)
            .replace("{category}", rng.choice(CATEGORIES), 1)
            .replace("{price}", rng.choice(PRICES), 1)
            .replace("{qty}", rng.choice(QTYS), 1)
        )
    prefix = rng.choice(PREFIXES)
    # "i want to search for" reads fine; "i want to i want" does not.
    if prefix == "i want to " and out.startswith(("i ", "i'", "what", "how", "where", "did")):
        prefix = ""
    return (prefix + out + rng.choice(SUFFIXES)).strip()


def generate(per_intent: int = 400, seed: int = 13) -> list[tuple[str, str]]:
    rng = random.Random(seed)
    data = [
        (_fill(rng.choice(TEMPLATES[intent]), rng), intent)
        for intent in INTENTS
        for _ in range(per_intent)
    ]
    rng.shuffle(data)
    return data


# Hand-written phrasings that are NOT produced by the templates, used to
# measure generalisation.
HELD_OUT: list[tuple[str, str]] = [
    ("show me running shoes under 3000", "search"),
    ("i'm searching for a lenovo laptop", "search"),
    ("find me some black t shirts", "search"),
    ("electronics please", "search"),
    ("pop this into my cart", "add_to_cart"),
    ("add two of them to my cart", "add_to_cart"),
    ("i would like to purchase this item", "add_to_cart"),
    ("please remove the laptop from my cart", "remove_from_cart"),
    ("take the shoes out", "remove_from_cart"),
    ("what have i got in my cart", "view_cart"),
    ("open my shopping cart", "view_cart"),
    ("i'm done, let's check out", "checkout"),
    ("proceed to payment", "checkout"),
    ("can you describe this item", "read_description"),
    ("tell me the details of this", "read_description"),
    ("where are my orders", "view_orders"),
    ("has my order been shipped", "view_orders"),
    ("go back to the home page", "go_home"),
    ("what commands can i use", "help"),
    ("i don't know what to say", "help"),
]
