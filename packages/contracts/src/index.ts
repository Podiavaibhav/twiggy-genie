import { z } from "zod";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const dietSchema = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export const allergenListSchema = z
  .array(z.string().trim().min(1).max(60))
  .max(30);

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.unknown()).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const rupees = z.number().nonnegative().max(10_000_000);

// ---------------------------------------------------------------------------
// Auth & profile
// ---------------------------------------------------------------------------

export const signupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(128),
  phone: z.string().trim().min(5).max(20).optional(),
  city: z.string().trim().min(2).max(80).default("Bengaluru"),
  address: z.string().trim().min(3).max(300).optional(),
  diet: dietSchema.default("veg"),
  allergens: allergenListSchema.default([]),
  budget: rupees.positive().max(100_000).default(500),
  preferredSpiceLevel: z.number().int().min(0).max(5).optional(),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Exact external evaluation contract for POST /api/eval/token.
 * `budget` is in rupees. Only `diet` and `city` are strictly required; the
 * defaults keep the endpoint tolerant of partial bodies while preserving the
 * documented contract.
 */
export const evalTokenRequestSchema = z.object({
  diet: dietSchema,
  allergens: allergenListSchema.default([]),
  city: z.string().trim().min(2).max(80),
  budget: rupees.positive().max(100_000).default(500),
});
export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;

export const evalTokenResponseSchema = z.object({ token: z.string() });

export const profileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().min(5).max(20).nullable().optional(),
    city: z.string().trim().min(2).max(80).optional(),
    address: z.string().trim().min(3).max(300).optional(),
    landmark: z.string().trim().max(120).nullable().optional(),
    postalCode: z.string().trim().max(12).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    diet: dietSchema.optional(),
    allergens: allergenListSchema.optional(),
    budget: rupees.positive().max(100_000).optional(),
    preferredSpiceLevel: z.number().int().min(0).max(5).nullable().optional(),
  })
  .strict();
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const profileSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  city: z.string(),
  address: z.string(),
  landmark: z.string().nullable(),
  postalCode: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  diet: dietSchema,
  allergens: z.array(z.string()),
  budget: z.number(),
  preferredSpiceLevel: z.number().nullable(),
});
export type ProfileOutput = z.infer<typeof profileSchema>;

export const userSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  authType: z.enum(["PASSWORD", "EVAL"]),
  createdAt: z.string(),
});
export type UserOutput = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({
  user: userSchema,
  profile: profileSchema,
  token: z.string(),
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

// ---------------------------------------------------------------------------
// Restaurants, dishes, search
// ---------------------------------------------------------------------------

export const searchRestaurantsInputSchema = z
  .object({
    city: z.string().trim().min(2).max(80).optional(),
    query: z.string().trim().max(200).optional(),
    cuisine: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
    diet: dietSchema.optional(),
    excludeAllergens: allergenListSchema.optional(),
    maxPrice: z.number().nonnegative().max(100_000).optional(),
    maxTotalBudget: z.number().nonnegative().max(100_000).optional(),
    minRating: z.number().min(0).max(5).optional(),
    maxEtaMinutes: z.number().int().min(1).max(600).optional(),
    spiceLevel: z.number().int().min(0).max(5).optional(),
    openNow: z.boolean().optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict();
export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema> & {
  maxSpiceLevel?: number;
  maxTotalBudgetPaise?: number;
  minPricePaise?: number;
};

export const dishSummarySchema = z.object({
  dishId: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  price: z.number(),
  diet: dietSchema,
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  mayContainAllergens: z.array(z.string()),
  isJainFriendly: z.boolean(),
  prepMinutes: z.number().int().nonnegative(),
  rating: z.number(),
  etaMinutes: z.number().int().nonnegative(),
  isAvailable: z.boolean(),
});
export type DishSummary = z.infer<typeof dishSummarySchema>;

export const restaurantResultSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  cuisines: z.array(z.string()),
  city: z.string(),
  description: z.string(),
  rating: z.number(),
  priceTier: z.number().int(),
  isOpen: z.boolean(),
  etaMinutes: z.number().int().nonnegative(),
  deliveryFee: z.number(),
  imageUrl: z.string(),
  matchingDishes: z.array(dishSummarySchema),
  matchedConstraints: z.array(z.string()),
});
export type RestaurantResult = z.infer<typeof restaurantResultSchema>;

export const searchRestaurantsOutputSchema = z.object({
  restaurants: z.array(restaurantResultSchema),
  count: z.number().int(),
  appliedConstraints: z.object({
    city: z.string(),
    diet: dietSchema,
    excludedAllergens: z.array(z.string()),
    maxTotalBudget: z.number().nullable(),
    maxPrice: z.number().nullable(),
    maxEtaMinutes: z.number().nullable(),
    minRating: z.number().nullable(),
    spiceLevel: z.number().nullable(),
    query: z.string().nullable(),
  }),
  excludedCount: z.number().int(),
});
export type SearchRestaurantsOutput = z.infer<typeof searchRestaurantsOutputSchema>;

export const dishSchema = z.object({
  dishId: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.string(),
  cuisine: z.string(),
  diet: dietSchema,
  isJainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  mayContainAllergens: z.array(z.string()),
  ingredients: z.array(z.string()),
  price: z.number(),
  prepMinutes: z.number().int().nonnegative(),
  rating: z.number(),
  isAvailable: z.boolean(),
  imageUrl: z.string(),
  etaMinutes: z.number().int().nonnegative().nullable(),
});
export type DishOutput = z.infer<typeof dishSchema>;

export const getMenuInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(64),
    category: z.string().trim().min(1).max(80).optional(),
    diet: dietSchema.optional(),
    excludeAllergens: allergenListSchema.optional(),
    includeUnavailable: z.boolean().optional(),
  })
  .strict();
export type GetMenuInput = z.infer<typeof getMenuInputSchema>;

export const getMenuOutputSchema = z.object({
  restaurant: z.object({
    restaurantId: z.string(),
    name: z.string(),
    cuisines: z.array(z.string()),
    city: z.string(),
    address: z.string(),
    description: z.string(),
    rating: z.number(),
    priceTier: z.number().int(),
    isOpen: z.boolean(),
    status: z.string(),
    openHours: z.string().nullable(),
    etaMinutes: z.number().int().nonnegative(),
    deliveryFee: z.number(),
    imageUrl: z.string(),
  }),
  categories: z.array(z.string()),
  dishes: z.array(dishSchema),
  appliedConstraints: z.object({
    diet: dietSchema,
    excludedAllergens: z.array(z.string()),
  }),
});
export type GetMenuOutput = z.infer<typeof getMenuOutputSchema>;

export const restaurantListQuerySchema = z.object({
  city: z.string().trim().min(2).max(80).optional(),
  cuisine: z.union([z.string(), z.array(z.string())]).optional(),
  diet: dietSchema.optional(),
  allergens: z.union([z.string(), z.array(z.string())]).optional(),
  maxPrice: z.coerce.number().nonnegative().max(100_000).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxEta: z.coerce.number().int().min(1).max(600).optional(),
  openNow: z
    .union([z.boolean(), z.string()])
    .transform((v) => (typeof v === "boolean" ? v : v === "true" || v === "1"))
    .optional(),
  query: z.string().trim().max(200).optional(),
  sort: z.enum(["relevance", "rating", "eta", "price"]).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const commerceSearchSchema = z
  .object({
    city: z.string().trim().min(2).max(80).optional(),
    query: z.string().trim().max(200).optional(),
    cuisine: z.array(z.string().trim().min(1).max(60)).optional(),
    diet: dietSchema.optional(),
    excludeAllergens: allergenListSchema.optional(),
    maxPrice: z.number().nonnegative().max(100_000).optional(),
    maxTotalBudget: z.number().nonnegative().max(100_000).optional(),
    minRating: z.number().min(0).max(5).optional(),
    maxEtaMinutes: z.number().int().min(1).max(600).optional(),
    spiceLevel: z.number().int().min(0).max(5).optional(),
    openNow: z.boolean().optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

export const addToCartInputSchema = z
  .object({
    dishId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(20),
    replaceExistingRestaurant: z.boolean().optional(),
  })
  .strict();
export type AddToCartInput = z.infer<typeof addToCartInputSchema>;

export const viewCartInputSchema = z.object({}).strict();

export const updateCartItemInputSchema = z
  .object({
    itemId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(20),
  })
  .strict();

export const cartItemSchema = z.object({
  itemId: z.string(),
  dishId: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unitPrice: z.number(),
  lineTotal: z.number(),
  diet: dietSchema,
  allergens: z.array(z.string()),
  imageUrl: z.string(),
  isAvailable: z.boolean(),
});
export type CartItemOutput = z.infer<typeof cartItemSchema>;

export const cartSafetySchema = z.object({
  dietValid: z.boolean(),
  allergensValid: z.boolean(),
  restaurantOpen: z.boolean(),
  budgetValid: z.boolean(),
  issues: z.array(z.string()),
});
export type CartSafetyOutput = z.infer<typeof cartSafetySchema>;

export const cartSchema = z.object({
  cartId: z.string().nullable(),
  version: z.number().int(),
  restaurant: z
    .object({ restaurantId: z.string(), name: z.string(), city: z.string() })
    .nullable(),
  items: z.array(cartItemSchema),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  currency: z.literal("INR"),
  etaMinutes: z.number().int().nullable(),
  etaBreakdown: z
    .object({
      prepMinutes: z.number().int(),
      distanceKm: z.number(),
      travelMinutes: z.number().int(),
      dispatchBufferMinutes: z.number().int(),
      etaMinutes: z.number().int(),
      isEstimate: z.boolean(),
    })
    .nullable(),
  budget: z.number(),
  safety: cartSafetySchema,
  isEmpty: z.boolean(),
});
export type CartOutput = z.infer<typeof cartSchema>;

// ---------------------------------------------------------------------------
// Preview / orders
// ---------------------------------------------------------------------------

export const previewOrderInputSchema = z
  .object({
    acknowledgeBudgetOverride: z.boolean().optional(),
  })
  .strict();
export type PreviewOrderInput = z.infer<typeof previewOrderInputSchema>;

export const restPreviewOrderInputSchema = z
  .object({
    cartId: z.string().min(1).max(64).optional(),
    acknowledgeBudgetOverride: z.boolean().optional(),
    perOrderBudget: rupees.positive().max(100_000).nullable().optional(),
  })
  .strict();

export const previewOutputSchema = z.object({
  confirmationId: z.string(),
  expiresAt: z.string(),
  cartId: z.string(),
  cartVersion: z.number().int(),
  restaurant: z.object({ restaurantId: z.string(), name: z.string(), city: z.string() }),
  deliveryAddress: z.object({ city: z.string(), address: z.string() }),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      unitPrice: z.number(),
      lineTotal: z.number(),
      diet: dietSchema,
      allergens: z.array(z.string()),
    }),
  ),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  budget: z.number().nullable(),
  etaMinutes: z.number().int(),
  etaBreakdown: z.object({
    prepMinutes: z.number().int(),
    distanceKm: z.number(),
    travelMinutes: z.number().int(),
    dispatchBufferMinutes: z.number().int(),
    etaMinutes: z.number().int(),
    isEstimate: z.boolean(),
  }),
  safety: z.object({
    dietValid: z.boolean(),
    allergensValid: z.boolean(),
    restaurantOpen: z.boolean(),
    budgetValid: z.boolean(),
  }),
  requiresHighValueAcknowledgement: z.boolean(),
  highValueThreshold: z.number(),
  committed: z.literal(false),
  message: z.string(),
});
export type PreviewOutput = z.infer<typeof previewOutputSchema>;

export const placeOrderInputSchema = z
  .object({
    confirmationId: z.string().trim().min(8).max(256),
    highValueAcknowledged: z.boolean().optional(),
  })
  .strict();
export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;

export const orderItemSchema = z.object({
  dishId: z.string().nullable(),
  dishName: z.string(),
  quantity: z.number().int(),
  unitPrice: z.number(),
  lineTotal: z.number(),
  diet: z.string(),
  allergens: z.array(z.string()),
});
export type OrderItemOutput = z.infer<typeof orderItemSchema>;

export const orderEventSchema = z.object({
  id: z.string(),
  fromStatus: z.string().nullable(),
  toStatus: z.string(),
  message: z.string(),
  createdAt: z.string(),
});
export type OrderEventOutput = z.infer<typeof orderEventSchema>;

export const orderSchema = z.object({
  orderId: z.string(),
  publicOrderNumber: z.string(),
  restaurant: z.object({ restaurantId: z.string(), name: z.string(), city: z.string() }),
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  items: z.array(orderItemSchema),
  deliveryAddress: z.record(z.unknown()),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  currency: z.literal("INR"),
  estimatedDeliveryMinutes: z.number().int(),
  placedAt: z.string(),
  acceptedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  isSimulated: z.boolean(),
  cancellingAllowed: z.boolean(),
  timeline: z.array(orderEventSchema),
  message: z.string(),
});
export type OrderOutput = z.infer<typeof orderSchema>;

export const trackOrderInputSchema = z
  .object({
    orderId: z.string().trim().min(1).max(64).optional(),
    publicOrderNumber: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.orderId || v.publicOrderNumber), {
    message: "Provide orderId or publicOrderNumber",
  });
export type TrackOrderInput = z.infer<typeof trackOrderInputSchema>;

export const cancelOrderInputSchema = z
  .object({
    orderId: z.string().trim().min(1).max(64),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type CancelOrderInput = z.infer<typeof cancelOrderInputSchema>;

export const listOrdersQuerySchema = z.object({
  status: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

// ---------------------------------------------------------------------------
// Genie chat
// ---------------------------------------------------------------------------

export const chatRequestSchema = z.object({
  sessionId: z.string().trim().min(1).max(100).optional(),
  message: z.string().trim().min(1).max(2000),
  engine: z.enum(["auto", "llm", "deterministic"]).optional(),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

// ---------------------------------------------------------------------------
// Bonus: group orders
// ---------------------------------------------------------------------------

export const groupOrderCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6,10}$/, "Invalid group order code");

export const startGroupOrderInputSchema = z
  .object({ restaurantId: z.string().trim().min(1).max(64) })
  .strict();
export type StartGroupOrderInput = z.infer<typeof startGroupOrderInputSchema>;

export const getGroupOrderInputSchema = z
  .object({ code: z.string().trim().min(4).max(16) })
  .strict();
export type GetGroupOrderInput = z.infer<typeof getGroupOrderInputSchema>;

export const groupOrderStatusSchema = z.enum(["OPEN", "PLACED", "CANCELLED"]);
export const groupOrderItemSchema = z.object({
  itemId: z.string(),
  memberId: z.string(),
  memberName: z.string(),
  dishId: z.string(),
  dishName: z.string(),
  quantity: z.number().int(),
  unitPrice: z.number(),
  lineTotal: z.number(),
  isAvailable: z.boolean(),
});
export const groupOrderMemberSchema = z.object({
  memberId: z.string(),
  name: z.string(),
  itemCount: z.number().int(),
  subtotal: z.number(),
});
export const groupOrderSchema = z.object({
  code: z.string(),
  shareUrl: z.string(),
  status: groupOrderStatusSchema,
  restaurant: z.object({ restaurantId: z.string(), name: z.string(), city: z.string() }),
  expiresAt: z.string(),
  members: z.array(groupOrderMemberSchema),
  items: z.array(groupOrderItemSchema),
  memberCount: z.number().int(),
  itemCount: z.number().int(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  isHost: z.boolean().optional(),
  order: z
    .object({
      orderId: z.string(),
      publicOrderNumber: z.string(),
      status: z.string(),
      total: z.number(),
    })
    .nullable()
    .optional(),
});
export type GroupOrderOutput = z.infer<typeof groupOrderSchema>;

export const groupOrderViewSchema = z.object({
  group: groupOrderSchema,
  menu: getMenuOutputSchema,
});
export type GroupOrderView = z.infer<typeof groupOrderViewSchema>;

export const createGroupOrderBodySchema = startGroupOrderInputSchema;
export const addGroupOrderItemBodySchema = z
  .object({
    memberName: z.string().trim().min(1).max(40),
    dishId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(20).default(1),
  })
  .strict();
export const updateGroupOrderItemBodySchema = z
  .object({
    memberName: z.string().trim().min(1).max(40),
    quantity: z.number().int().min(0).max(20),
  })
  .strict();
export const removeGroupOrderItemBodySchema = z
  .object({ memberName: z.string().trim().min(1).max(40) })
  .strict();
export const groupCheckoutBodySchema = z
  .object({ acknowledgeBudgetOverride: z.boolean().optional() })
  .strict();
export const groupConfirmBodySchema = z
  .object({
    confirmationId: z.string().trim().min(8).max(256),
    highValueAcknowledged: z.boolean().optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Bonus: voice and moment context
// ---------------------------------------------------------------------------

export const transcribeBodySchema = z
  .object({
    audioBase64: z.string().min(16).max(9_000_000),
    mimeType: z
      .string()
      .trim()
      .max(80)
      .regex(/^audio\/[a-z0-9.+-]+(?:;\s*codecs=[a-z0-9.,"-]+)?$/i),
  })
  .strict();
export type TranscribeBody = z.infer<typeof transcribeBodySchema>;

export const momentOutputSchema = z.object({
  city: z.string(),
  localTime: z.string(),
  date: z.string(),
  weekday: z.string(),
  partOfDay: z.string(),
  weather: z
    .object({
      temperatureC: z.number(),
      feelsLikeC: z.number(),
      condition: z.string(),
      precipitationMm: z.number(),
      isDay: z.boolean(),
    })
    .nullable(),
});
export type MomentOutput = z.infer<typeof momentOutputSchema>;

export const userMemoryOutputSchema = z.object({
  favoriteDishes: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      restaurantId: z.string(),
      restaurantName: z.string(),
      score: z.number(),
    }),
  ),
  favoriteRestaurants: z.array(
    z.object({ restaurantId: z.string(), name: z.string(), score: z.number() }),
  ),
  preferredCuisines: z.array(z.object({ cuisine: z.string(), score: z.number() })),
  mentionedCravings: z.array(z.string()),
  conversationCount: z.number().int(),
  usualOrder: z
    .object({
      publicOrderNumber: z.string(),
      restaurantId: z.string(),
      restaurantName: z.string(),
      items: z.array(z.object({ dishId: z.string().nullable(), dishName: z.string(), quantity: z.number().int() })),
      total: z.number(),
    })
    .nullable(),
  summary: z.string(),
});
export type UserMemoryOutput = z.infer<typeof userMemoryOutputSchema>;

export const cartIdParamSchema = z.object({ cartId: z.string().min(1).max(64) });
export const itemIdParamSchema = z.object({ itemId: z.string().min(1).max(64) });
export const restaurantIdParamSchema = z.object({ restaurantId: z.string().trim().min(1).max(64) });
export const dishIdParamSchema = z.object({ dishId: z.string().trim().min(1).max(64) });
export const orderIdParamSchema = z.object({ orderId: z.string().trim().min(1).max(64) });
