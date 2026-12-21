import { createFileRoute } from "@tanstack/react-router";
import { DataModelDiagram, JourneyDiagram, PriceDiagram, SetupOrderDiagram, WeeklyMenuDiagram } from "../../../../components/catalog/guide-diagrams";

export const Route = createFileRoute("/app/staff/settings/catalogue-guide")({ component: CatalogueGuide });

const Mono = ({ children }: { children: string }) => <code>{children}</code>;

function CatalogueGuide() {
  return (
    <article className="guide">
      <p className="text-muted-foreground">
        The catalogue is where you define what you sell, what you cook and how it is priced. The website, the weekly menu, checkout, the kitchen and dispatch all read from it. This page shows how to set it up, in what order, and where each piece lands in the app.
      </p>

      <h2><small>01 · THE IDEA</small>Three questions, one catalogue</h2>
      <p>Before the first order can be taken, a meal-plan business has to answer three questions. The Catalog page splits its nine screens into the same three groups, so a new kitchen can work down the page.</p>
      <div className="guide-grid">
        <div className="guide-card"><h4>What do we sell?</h4><p><b>Plans</b> (Balanced, Vegetarian…), the <b>portion sizes</b> each plan offers, and the <b>meal sizes</b> that set which meals a customer can pick and what they cost.</p></div>
        <div className="guide-card"><h4>What do we cook?</h4><p><b>Ingredients</b> with nutrition and buying price, <b>meal times</b>, and <b>dishes</b> with a recipe per plan, grouped into <b>categories</b> (Breakfast, Lunch…).</p></div>
        <div className="guide-card"><h4>How is it sent and charged?</h4><p><b>Order periods</b> (length and delivery days), <b>discounts</b> by period or meal size, and <b>coupons</b> customers type at checkout.</p></div>
      </div>
      <p>Nothing here is a copy. Whether a plan can be sold, the nutrition per serving and the food cost are worked out from these rows when needed, so fixing one row fixes every place that shows it.</p>

      <h2><small>02 · SETUP ORDER</small>Fill the nine screens in this order</h2>
      <p>Each step uses something from an earlier one: portion sizes before plans, ingredients before dishes.</p>
      <figure>
        <SetupOrderDiagram />
        <figcaption id="c1">The Catalog page, as built. Step 6 (highlighted) is where most of the work is: a typical kitchen has hundreds of dishes, each with a recipe per plan.</figcaption>
      </figure>
      <div className="guide-table"><table>
        <thead><tr><th>#</th><th>Screen</th><th>What you enter</th><th>Needs</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Portion sizes</td><td>Names like Small, Medium, Large, each with a <b>scale</b>: the percent of the recipe grams served. The key is made once from the name and never changes.</td><td>Nothing</td></tr>
          <tr><td>2</td><td>Plans</td><td>Name, description, picture link, vegetarian-only, which portion sizes it offers and which dish categories it uses.</td><td>1</td></tr>
          <tr><td>3</td><td>Meal sizes</td><td>For one plan and one portion size: the dishes the customer receives, each with a category and an amount, and the <b>base price per delivery day</b> for all of them.</td><td>1, 2</td></tr>
          <tr><td>4</td><td>Ingredients</td><td>Nutrition per 100 g as served, raw buying price per kg and the yield after cooking. Retire an ingredient instead of deleting it.</td><td>Nothing</td></tr>
          <tr><td>5</td><td>Meal times</td><td>Breakfast, mid-morning, lunch, evening snack, dinner, midnight: the times of day a customer picks from.</td><td>Nothing</td></tr>
          <tr><td>6</td><td>Dishes &amp; Categories</td><td><b>Categories</b>: switch them on, set the meal times each may be delivered at and the plans that use them. <b>Dishes</b>: code, name, vegetarian flag, region, description, cycle day, and a <b>recipe per plan</b> (ingredient grams for S, M and L). Tick the plans a dish is offered to.</td><td>2, 4, 5</td></tr>
          <tr><td>7</td><td>Order periods</td><td>The lengths you sell: a number of days, a number of weeks, or custom dates the customer chooses. And the weekday sets offered (for example Mon to Fri).</td><td>Nothing</td></tr>
          <tr><td>8</td><td>Discounts</td><td>Two kinds: by order period and by meal size. Each takes a percent off, or a flat amount off every delivery day.</td><td>3, 7</td></tr>
          <tr><td>9</td><td>Coupons</td><td>Percent or flat amount off, a minimum order, start and end dates, use limits, and first-order-only.</td><td>Nothing</td></tr>
        </tbody>
      </table></div>
      <div className="guide-callout"><b>You will loop back to Plans.</b> A plan needs categories and dishes before it can be sold, and those only exist after step 6. The Plans page tells you what is still missing, with the screen and the clicks to fix it (section 04).</div>

      <h2><small>03 · DATA MODEL</small>How the pieces connect</h2>
      <p>Two sides meet at the <b>plan</b>. The <em>selling</em> side (left) says what a customer can buy. The <em>cooking</em> side (right) says what is cooked. A <b>category</b> is the bridge: meal sizes list the categories a customer receives, and dishes live in categories.</p>
      <figure>
        <DataModelDiagram />
        <figcaption id="c2">Plans connect to portion sizes, categories and dishes through three join tables. A recipe line also carries a plan key, so the same dish can have a different recipe for each plan it is offered to.</figcaption>
      </figure>
      <h3>Rules worth knowing</h3>
      <ul>
        <li><b>A dish reaches a plan in two steps.</b> <Mono>dish_plans</Mono> says the plan is offered the dish; <Mono>recipe_lines</Mono> says how it is cooked for that plan. A dish with no recipe for a plan shows no calories there, and the public menu leaves it out.</li>
        <li><b>Categories are matched by key text, not a foreign key.</b> Meal size items and dishes say <Mono>category = &quot;lunch&quot;</Mono>. Change the label freely; never change the key.</li>
        <li><b>Meal times are linked to categories.</b> A category with no meal times may be delivered at any. One with several is split into one slot per meal time on the menu (<Mono>category@time</Mono>).</li>
        <li><b>The customer picks meals, the price follows.</b> A customer picks any set of a size’s meal times, at least the minimum in Settings → Kitchen (2 by default). The price is the base price times the share of the picked meals, by amount, rounded to the whole dirham.</li>
        <li><b>Money is whole fils</b> (100 fils = 1 AED). Nutrition is stored times ten and percent discounts times a hundred (1000 = 10%), so nothing is a float.</li>
        <li><b>Cycle day.</b> Imported dishes carry the day of the kitchen’s rotating calendar they belong to (1, 2, 3…). A dish added in the app has cycle day 0: it exists but is not part of the rotation, so “Fill missing dishes” skips it.</li>
      </ul>

      <h2><small>04 · WHEN A PLAN IS ON SALE</small>Nothing is stored; it is worked out</h2>
      <p>A plan is <span className="guide-pill on">on sale</span>, <span className="guide-pill off">not on sale</span> or <span className="guide-pill">retired</span>. The Plans page recomputes this from the catalogue each time and lists what is missing as an <b>Action required</b> box, with the clicks that fix it.</p>
      <div className="guide-table"><table>
        <thead><tr><th>The plan needs…</th><th>Where you fix it</th></tr></thead>
        <tbody>
          <tr><td>At least one portion size ticked</td><td>Plans, pencil icon, tick a size under Portion sizes</td></tr>
          <tr><td>A meal size with its meals and a price. A size is only sold when at least the minimum number of meals have a dish and a delivery time</td><td>Meal sizes, New meal size</td></tr>
          <tr><td>Dish categories picked</td><td>Plans, pencil icon, tick them under Categories</td></tr>
          <tr><td>At least one dish offered to the plan</td><td>Dishes, open a dish, Add recipe for this plan, tick the plan</td></tr>
        </tbody>
      </table></div>
      <p>One check is softer. If a meal size includes a category the plan has no dish for (say Dinner, on a plan with only breakfast dishes), that meal is not sold on those sizes. The plan stays on sale, and the Action box names the category and the sizes affected.</p>
      <p>The public site adds one filter: a plan appears on <Mono>/plans</Mono> and the home page only if it is active <em>and</em> has at least one size with something to sell.</p>

      <h2><small>05 · WEEKLY MENU</small>From “can be cooked” to “will be cooked”</h2>
      <p>The catalogue says which dishes <em>can</em> be cooked. The weekly menu says which dishes <em>will</em> be, day by day. A menu week is either a draft or released, and only a released week is visible outside the kitchen.</p>
      <figure>
        <WeeklyMenuDiagram />
        <figcaption id="c3">Everything outside the kitchen reads the released week and nothing else. Until a week is released, the public menu shows “not out yet” for it.</figcaption>
      </figure>
      <h3>What blocks a release, and how to clear it</h3>
      <p>Release looks at every delivery day from today on (the kitchen’s delivery days, plus any day that already has a scheduled delivery). For each plan that is on sale and each meal slot its sizes use, the day must have a dish it can serve. When one is missing, the menu names the day, plan and meal, and says why:</p>
      <div className="guide-table"><table>
        <thead><tr><th>Reason</th><th>Meaning</th><th>Fix</th></tr></thead>
        <tbody>
          <tr><td>Can repeat</td><td>The plan has cooked dishes in that category with a cycle day.</td><td>Press Fill missing dishes.</td></tr>
          <tr><td>No cycle day</td><td>The plan has cooked dishes there, but every one has cycle day 0.</td><td>Give a dish a cycle day, then fill.</td></tr>
          <tr><td>No recipe</td><td>Dishes are offered to the plan in that category, but none has a recipe for it.</td><td>Open a dish, Add recipe for this plan.</td></tr>
          <tr><td>No dish</td><td>No dish in that category is offered to the plan (or none passes its vegetarian rule).</td><td>Add a dish, or offer an existing one to the plan.</td></tr>
        </tbody>
      </table></div>
      <ul>
        <li><b>Fill missing dishes</b> only adds. It uses the plan’s own dishes for that category, walks the cycle days from today, and starts again at the first when the cycle ends. For lunch and dinner it lists vegetarian dishes first. It never changes what is already on the menu.</li>
        <li><b>A day that has gone never blocks a release.</b> It was cooked or it was not; there is nothing left to fix.</li>
        <li><b>A customer’s pick</b> is one dish for one meal on one day, saved against the week it came from.</li>
        <li><b>The public menu</b> lists, for the chosen day, each meal and its dishes with calories and protein per plan. Grams and costs are never shown publicly.</li>
      </ul>

      <h2><small>06 · PRICE</small>How an order’s total is built</h2>
      <p>Prices live in the catalogue, but an order does not point back at them. When an order is placed it <b>copies</b> every number it used, so changing a price, discount, coupon or the VAT rate later never rewrites an order already taken. The steps run in this order:</p>
      <figure>
        <PriceDiagram />
        <figcaption id="c4">Left: the order in which a price is built. Right: the order fields that keep a copy. VAT sits outside the chain because UAE consumer prices already contain it.</figcaption>
      </figure>
      <h3>The rules inside each step</h3>
      <ul>
        <li><b>Automatic discounts</b> come in two kinds: by <em>order period</em> and by <em>meal size</em>. Of each kind, only one applies: the best one the order qualifies for. The kinds then add up, and a cap (Settings) limits the total. Each can be a percent, or a flat amount off every delivery day.</li>
        <li><b>A coupon</b> comes off after the automatic discounts and only takes the room under the cap they left. It is refused, not recorded, when it would give nothing. Refusals: unknown, not started, expired, below the minimum, used up, already used by this customer, first order only, and too many tries (20 an hour).</li>
        <li><b>Coins</b> come off last. The customer chooses whether to use them; the server decides how many.</li>
      </ul>

      <h2><small>07 · LINK TO THE APP</small>Where the catalogue shows up</h2>
      <figure>
        <JourneyDiagram />
        <figcaption id="c5">The sell path turns catalogue rows into an order and its delivery stops. The cook path turns dishes into a released week that customers, the kitchen and the public menu read.</figcaption>
      </figure>
      <div className="guide-table"><table>
        <thead><tr><th>Catalogue part</th><th>Shown to</th><th>Where in the code</th></tr></thead>
        <tbody>
          <tr><td>Plans, sizes, prices</td><td>Public <Mono>/plans</Mono>, home page cards, the <Mono>/plan</Mono> builder</td><td><Mono>lib/catalog/public.ts</Mono>, <Mono>lib/subscribe/public.ts</Mono>, <Mono>lib/home-plans.ts</Mono></td></tr>
          <tr><td>Dishes (name, veg, description)</td><td>Public <Mono>/dishes</Mono> and dish pages; grams and costs hidden</td><td><Mono>lib/catalog/public.ts</Mono></td></tr>
          <tr><td>Plan on sale, Action required</td><td>Staff Plans page</td><td><Mono>lib/catalog/plan-sale.ts</Mono></td></tr>
          <tr><td>Recipes, nutrition, food cost</td><td>Staff dish page, public menu calories</td><td><Mono>lib/kitchen/service.ts</Mono></td></tr>
          <tr><td>Weekly menu, release rules</td><td>Staff Weekly menus, customer <Mono>/app/menu</Mono>, public <Mono>/menu</Mono></td><td><Mono>lib/menu/service.ts</Mono></td></tr>
          <tr><td>Meal pick and price</td><td>Customer <Mono>/app/subscribe</Mono>, staff New order</td><td><Mono>lib/orders/meal-pick.ts</Mono></td></tr>
          <tr><td>Discounts, coupons</td><td>Same checkout, staff New order</td><td><Mono>lib/discounts/pricing.ts</Mono>, <Mono>lib/coupons/pricing.ts</Mono></td></tr>
          <tr><td>Delivery stops, address gaps</td><td>Staff Dispatch</td><td><Mono>lib/dispatch/service.ts</Mono></td></tr>
        </tbody>
      </table></div>

      <h2><small>08 · CHECKLIST</small>Bringing a new plan to life</h2>
      <ol>
        <li>Make sure the portion sizes it needs exist (Catalog → Portion sizes).</li>
        <li>Create the plan (Plans → New plan). Tick its sizes and the categories it uses.</li>
        <li>Check every ingredient its recipes need exists, with nutrition and price (Ingredients).</li>
        <li>For each dish the plan should serve: open the dish → Add recipe for this plan → enter grams for S, M, L → tick the plan. Give new dishes a cycle day if they should join the rotation.</li>
        <li>Create a meal size per portion: choose the plan, tick its meals, set the price (Meal sizes).</li>
        <li>Open Plans and read the Action required box. When it is empty, the plan is on sale.</li>
        <li>Open the next menu week, press Fill missing dishes, then Release. The public plan and menu pages update at once.</li>
      </ol>
    </article>
  );
}
