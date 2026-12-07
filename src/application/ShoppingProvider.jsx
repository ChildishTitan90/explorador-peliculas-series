import { useShoppingCart } from "./useShoppingCart";
import { ShoppingContext } from "./ShoppingContext";

export default function ShoppingProvider({ user, authLoading, children }) {
  const store = useShoppingCart(user);
  return <ShoppingContext.Provider value={{ ...store, user, authLoading }}>{children}</ShoppingContext.Provider>;
}
