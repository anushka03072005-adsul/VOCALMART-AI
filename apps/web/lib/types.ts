export type UserRole = "CUSTOMER" | "ADMIN";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface CategoryRef {
  id: number;
  name: string;
  slug: string;
}

export interface Category extends CategoryRef {
  description: string | null;
  parent_id: number | null;
  is_active: boolean;
  children: Category[];
}

export interface AttributeValue {
  id: number;
  value: string;
  slug: string;
}

export interface AttributeDefinition {
  id: number;
  name: string;
  slug: string;
  data_type: "TEXT" | "NUMBER" | "BOOLEAN";
  description: string | null;
  is_filterable: boolean;
  values: AttributeValue[];
}

export interface CategoryDetail extends Category {
  attributes: { attribute: AttributeDefinition; is_required: boolean }[];
}

export interface ProductImage {
  id: number;
  image_url: string;
  alt_text: string | null;
  display_order: number;
  is_primary: boolean;
}

export interface ProductListItem {
  id: number;
  name: string;
  slug: string;
  price: string;
  /** List price before discount, when discounted. */
  mrp: string | null;
  /** Average rating out of 5. */
  rating: string | null;
  rating_count: number;
  thumbnail_url: string | null;
  stock_quantity: number;
  in_stock: boolean;
  category: CategoryRef;
  primary_image: ProductImage | null;
}

export interface ProductAttribute {
  attribute: string;
  attribute_slug: string;
  value: string;
  value_slug: string;
}

export interface ProductDetail extends ProductListItem {
  description: string | null;
  is_active: boolean;
  is_published: boolean;
  created_at: string;
  images: ProductImage[];
  attributes: ProductAttribute[];
  accessible_description: string;
}

export interface Facet {
  attribute: string;
  slug: string;
  values: { value: string; slug: string; count: number }[];
}

export interface ProductPage {
  items: ProductListItem[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
  facets: Facet[];
}

export interface CartItem {
  product: ProductListItem;
  quantity: number;
  line_total: string;
  available: boolean;
}

export interface Cart {
  items: CartItem[];
  item_count: number;
  subtotal: string;
  shipping_fee: string;
  total: string;
  currency: string;
}

export interface Address {
  id: number;
  label: string;
  full_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
  created_at: string;
}

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "PAYMENT_FAILED";

export interface OrderItem {
  product_id: number | null;
  product_name: string;
  product_slug: string;
  unit_price: string;
  quantity: number;
  line_total: string;
}

export interface Payment {
  provider: string;
  provider_order_id: string;
  provider_payment_id: string | null;
  amount: string;
  status: "CREATED" | "CAPTURED" | "FAILED";
  failure_reason: string | null;
  created_at: string;
}

export type PaymentMethod = "ONLINE" | "COD";

export interface Order {
  order_number: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  subtotal: string;
  shipping_fee: string;
  total: string;
  currency: string;
  shipping_address: Omit<Address, "id" | "is_default" | "created_at">;
  created_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  items: OrderItem[];
  payments: Payment[];
}

export interface RazorpayCheckout {
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  order_number: string;
  name: string;
  email: string;
  /** Big orders are paid in parts (Razorpay limits each payment): which part, of how many. */
  part: number;
  parts: number;
  /** The whole order, in paise. */
  order_total: number;
}

export interface VoiceProduct {
  slug: string;
  name: string;
  price: string;
  spoken_price: string;
  in_stock: boolean;
}

export interface VoiceResponse {
  transcript: string;
  intent: string;
  confidence: number;
  speech: string;
  action: { type: string; url?: string | null };
  cart_updated: boolean;
  products: VoiceProduct[];
}
