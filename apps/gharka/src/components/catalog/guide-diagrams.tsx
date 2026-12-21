// Diagrams for the Catalogue guide. Styles are the .guide-svg rules in styles.css; colours follow the admin tokens.

export function SetupOrderDiagram() {
  return (
    <svg className="guide-svg" viewBox="0 0 960 340" role="img" aria-label="The nine catalogue screens in three rows: Plans, Menu, and Delivery and pricing, each read left to right in setup order." aria-describedby="c1">
      <defs><marker id="a1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
      <text className="row" x="20" y="22">PLANS · WHAT YOU SELL</text>
      <rect className="bx" x="20" y="34" width="270" height="64" rx="16"/><circle className="dot" cx="44" cy="66" r="13"/><text className="num" x="44" y="70">1</text>
      <text className="tb" x="68" y="62">Portion sizes</text><text className="s" x="68" y="81">The sizes plans can offer</text>
      <rect className="bx" x="345" y="34" width="270" height="64" rx="16"/><circle className="dot" cx="369" cy="66" r="13"/><text className="num" x="369" y="70">2</text>
      <text className="tb" x="393" y="62">Plans</text><text className="s" x="393" y="81">The plans a customer picks from</text>
      <rect className="bx" x="670" y="34" width="270" height="64" rx="16"/><circle className="dot" cx="694" cy="66" r="13"/><text className="num" x="694" y="70">3</text>
      <text className="tb" x="718" y="62">Meal sizes</text><text className="s" x="718" y="81">What the customer starts with</text>
      <line className="ln" x1="290" y1="66" x2="343" y2="66" markerEnd="url(#a1)"/><line className="ln" x1="615" y1="66" x2="668" y2="66" markerEnd="url(#a1)"/>
    
      <text className="row" x="20" y="132">MENU · WHAT YOU COOK</text>
      <rect className="bx" x="20" y="144" width="270" height="64" rx="16"/><circle className="dot" cx="44" cy="176" r="13"/><text className="num" x="44" y="180">4</text>
      <text className="tb" x="68" y="172">Ingredients</text><text className="s" x="68" y="191">Nutrition, buy price, yield</text>
      <rect className="bx" x="345" y="144" width="270" height="64" rx="16"/><circle className="dot" cx="369" cy="176" r="13"/><text className="num" x="369" y="180">5</text>
      <text className="tb" x="393" y="172">Meal times</text><text className="s" x="393" y="191">When food is delivered</text>
      <rect className="hi" x="670" y="144" width="270" height="64" rx="16"/><circle className="dot" cx="694" cy="176" r="13"/><text className="num" x="694" y="180">6</text>
      <text className="tb" x="718" y="172">Dishes &amp; Categories</text><text className="s" x="718" y="191">Dishes, their recipes and plans</text>
      <line className="ln" x1="290" y1="176" x2="343" y2="176" markerEnd="url(#a1)"/><line className="ln" x1="615" y1="176" x2="668" y2="176" markerEnd="url(#a1)"/>
    
      <text className="row" x="20" y="242">DELIVERY AND PRICING · HOW IT IS SENT AND CHARGED</text>
      <rect className="bx" x="20" y="254" width="270" height="64" rx="16"/><circle className="dot" cx="44" cy="286" r="13"/><text className="num" x="44" y="290">7</text>
      <text className="tb" x="68" y="282">Order periods</text><text className="s" x="68" y="301">Lengths and delivery days sold</text>
      <rect className="bx" x="345" y="254" width="270" height="64" rx="16"/><circle className="dot" cx="369" cy="286" r="13"/><text className="num" x="369" y="290">8</text>
      <text className="tb" x="393" y="282">Discounts</text><text className="s" x="393" y="301">Money off by period or size</text>
      <rect className="bx" x="670" y="254" width="270" height="64" rx="16"/><circle className="dot" cx="694" cy="286" r="13"/><text className="num" x="694" y="290">9</text>
      <text className="tb" x="718" y="282">Coupons</text><text className="s" x="718" y="301">Codes customers type</text>
      <line className="ln" x1="290" y1="286" x2="343" y2="286" markerEnd="url(#a1)"/><line className="ln" x1="615" y1="286" x2="668" y2="286" markerEnd="url(#a1)"/>
    </svg>
  );
}

export function DataModelDiagram() {
  return (
    <svg className="guide-svg" viewBox="0 0 960 540" role="img" aria-label="Catalogue tables. Plans sit in the middle. Portion sizes, meal sizes and meal size items are on the selling side; dish categories, meal times, dishes, recipe lines and ingredients are on the cooking side." aria-describedby="c2">
      <defs><marker id="a2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
      <rect className="bx" x="380" y="30" width="200" height="64" rx="14"/><text className="t" x="396" y="56">portion_sizes</text><text className="s" x="396" y="76">Small, Medium… scale %</text>
      <rect className="hi" x="380" y="170" width="200" height="64" rx="14"/><text className="t" x="396" y="196">plans</text><text className="s" x="396" y="216">what customers pick</text>
      <rect className="bx" x="40" y="170" width="200" height="64" rx="14"/><text className="t" x="56" y="196">meal_sizes</text><text className="s" x="56" y="216">plan × portion + price</text>
      <rect className="bx" x="40" y="310" width="200" height="64" rx="14"/><text className="t" x="56" y="336">meal_size_items</text><text className="s" x="56" y="356">one row per dish received</text>
      <rect className="bx" x="380" y="310" width="200" height="64" rx="14"/><text className="t" x="396" y="336">dish_categories</text><text className="s" x="396" y="356">Breakfast, Lunch, Dinner…</text>
      <rect className="bx" x="380" y="450" width="200" height="64" rx="14"/><text className="t" x="396" y="476">meal_times</text><text className="s" x="396" y="496">when food is delivered</text>
      <rect className="bx" x="720" y="170" width="200" height="64" rx="14"/><text className="t" x="736" y="196">dishes</text><text className="s" x="736" y="216">code, name, veg, cycle day</text>
      <rect className="bx" x="720" y="310" width="200" height="64" rx="14"/><text className="t" x="736" y="336">recipe_lines</text><text className="s" x="736" y="356">grams S/M/L per dish + plan</text>
      <rect className="bx" x="720" y="450" width="200" height="64" rx="14"/><text className="t" x="736" y="476">ingredients</text><text className="s" x="736" y="496">nutrition, price, yield</text>
      <text className="row" x="40" y="22">SELLING</text><text className="row" x="720" y="22">COOKING</text>
      <line className="ln" x1="480" y1="94" x2="480" y2="170"/><text className="lab" x="490" y="136">plan_sizes</text>
      <line className="ln" x1="240" y1="202" x2="378" y2="202" markerEnd="url(#a2)"/><text className="lab" x="310" y="194" textAnchor="middle">plan_id</text>
      <line className="ln" x1="140" y1="310" x2="140" y2="236" markerEnd="url(#a2)"/><text className="lab" x="150" y="276">meal_size_id</text>
      <line className="ln" x1="480" y1="310" x2="480" y2="234"/><text className="lab" x="470" y="276" textAnchor="end">category_plans</text>
      <line className="ln ds" x1="240" y1="342" x2="378" y2="342" markerEnd="url(#a2)"/><text className="lab" x="310" y="334" textAnchor="middle">category</text>
      <line className="ln" x1="720" y1="202" x2="580" y2="202"/><text className="lab" x="650" y="194" textAnchor="middle">dish_plans</text>
      <line className="ln ds" x1="720" y1="234" x2="582" y2="322" markerEnd="url(#a2)"/><text className="lab" x="598" y="256">category</text>
      <line className="ln" x1="820" y1="310" x2="820" y2="236" markerEnd="url(#a2)"/><text className="lab" x="830" y="276">dish_id</text>
      <line className="ln" x1="820" y1="374" x2="820" y2="448" markerEnd="url(#a2)"/><text className="lab" x="830" y="416">ingredient_id</text>
      <line className="ln" x1="480" y1="374" x2="480" y2="450"/><text className="lab" x="490" y="416">category_meal_times</text>
      <line className="ln" x1="40" y1="470" x2="90" y2="470" markerEnd="url(#a2)"/><text className="lab" x="100" y="474">points at the row it belongs to</text>
      <line className="ln ds" x1="40" y1="492" x2="90" y2="492" markerEnd="url(#a2)"/><text className="lab" x="100" y="496">matched by key text, no foreign key</text>
      <line className="ln" x1="40" y1="514" x2="90" y2="514"/><text className="lab" x="100" y="518">join table (many to many)</text>
    </svg>
  );
}

export function WeeklyMenuDiagram() {
  return (
    <svg className="guide-svg" viewBox="0 0 960 370" role="img" aria-label="Dishes with cycle days fill a draft menu week. Release moves it to released. Customers, the kitchen and the public menu then read only the released week." aria-describedby="c3">
      <defs><marker id="a3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
      <rect className="bx" x="40" y="14" width="220" height="60" rx="16"/><text className="tb" x="58" y="40">Dishes by cycle day</text><text className="s" x="58" y="58">dishes.cycle_day 1 … N</text>
      <line className="ln" x1="150" y1="74" x2="150" y2="128" markerEnd="url(#a3)"/>
      <text className="lab" x="162" y="98">Fill missing dishes</text><text className="lab" x="162" y="113">follows cycle days, restarts at day 1</text>
      <rect className="bx" x="40" y="130" width="220" height="64" rx="16"/><text className="tb" x="58" y="156">Draft week</text><text className="s" x="58" y="177">public /menu says “not out yet”</text>
      <rect className="hi" x="700" y="130" width="220" height="64" rx="16"/><text className="tb" x="718" y="156">Released week</text><text className="s" x="718" y="177">visible to customers</text>
      <line className="ac" x1="260" y1="162" x2="698" y2="162" markerEnd="url(#a3)"/>
      <text className="lab" x="480" y="152" textAnchor="middle">Release</text>
      <text className="lab" x="480" y="182" textAnchor="middle">every delivery day from today needs a dish</text>
      <text className="lab" x="480" y="197" textAnchor="middle">for each plan and meal; past days are ignored</text>
      <line className="ln" x1="810" y1="194" x2="425" y2="288" markerEnd="url(#a3)"/>
      <line className="ln" x1="810" y1="194" x2="635" y2="288" markerEnd="url(#a3)"/>
      <line className="ln" x1="810" y1="194" x2="845" y2="288" markerEnd="url(#a3)"/>
      <rect className="bx" x="330" y="290" width="190" height="60" rx="16"/><text className="tb" x="346" y="315">Customers pick</text><text className="s" x="346" y="334">one dish per meal, per day</text>
      <rect className="bx" x="540" y="290" width="190" height="60" rx="16"/><text className="tb" x="556" y="315">Kitchen</text><text className="s" x="556" y="334">prep counts, nutrition, cost</text>
      <rect className="bx" x="750" y="290" width="190" height="60" rx="16"/><text className="tb" x="766" y="315">Public /menu</text><text className="s" x="766" y="334">this week, by meal and plan</text>
    </svg>
  );
}

export function PriceDiagram() {
  return (
    <svg className="guide-svg" viewBox="0 0 960 440" role="img" aria-label="Five steps build an order total in order: price per day times delivery days, automatic discounts, coupon, coins, total. Each step is copied into fields on the order row. VAT is already inside the price and is only recorded." aria-describedby="c4">
      <defs><marker id="a4" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
      <text className="row" x="30" y="26">HOW THE TOTAL IS BUILT</text><text className="row" x="574" y="34">ORDER ROW, COPIED AT CHECKOUT</text>
      <rect x="550" y="14" width="380" height="350" rx="18" fill="none" stroke="var(--brand)" strokeWidth="1.8"/>
      <rect className="bx" x="30" y="44" width="340" height="48" rx="14"/><text className="tb" x="48" y="66">Price per day × delivery days</text><text className="s" x="48" y="84">meal size price for the meals picked</text>
      <rect className="bx" x="30" y="110" width="340" height="48" rx="14"/><text className="tb" x="48" y="132">Automatic discounts</text><text className="s" x="48" y="150">best of each kind, kinds add up, capped</text>
      <rect className="bx" x="30" y="176" width="340" height="48" rx="14"/><text className="tb" x="48" y="198">Coupon</text><text className="s" x="48" y="216">after discounts, inside the same cap</text>
      <rect className="bx" x="30" y="242" width="340" height="48" rx="14"/><text className="tb" x="48" y="264">Coins</text><text className="s" x="48" y="282">last; the server picks how many</text>
      <rect className="hi" x="30" y="308" width="340" height="48" rx="14"/><text className="tb" x="48" y="330">Total</text><text className="s" x="48" y="348">whole fils, after everything above</text>
      <line className="ln" x1="200" y1="92" x2="200" y2="108" markerEnd="url(#a4)"/><line className="ln" x1="200" y1="158" x2="200" y2="174" markerEnd="url(#a4)"/><line className="ln" x1="200" y1="224" x2="200" y2="240" markerEnd="url(#a4)"/><line className="ln" x1="200" y1="290" x2="200" y2="306" markerEnd="url(#a4)"/>
      <line className="ln" x1="370" y1="68" x2="548" y2="68" markerEnd="url(#a4)"/><text className="t" x="574" y="73">price_per_day, days</text>
      <line className="ln" x1="370" y1="134" x2="548" y2="134" markerEnd="url(#a4)"/><text className="t" x="574" y="139">discount_pct, discount</text>
      <line className="ln" x1="370" y1="200" x2="548" y2="200" markerEnd="url(#a4)"/><text className="t" x="574" y="205">coupon_code, coupon_discount</text>
      <line className="ln" x1="370" y1="266" x2="548" y2="266" markerEnd="url(#a4)"/><text className="t" x="574" y="271">coins_used, coin_discount</text>
      <line className="ln" x1="370" y1="332" x2="548" y2="332" markerEnd="url(#a4)"/><text className="t" x="574" y="337">total</text>
      <rect className="wm" x="30" y="378" width="900" height="48" rx="14"/>
      <text className="tb" x="48" y="400">VAT is not a step</text><text className="s" x="48" y="418">Prices already include it, so no total changes. vat_bps is copied from Settings only so the receipt can say “Includes X% VAT”.</text>
    </svg>
  );
}

export function JourneyDiagram() {
  return (
    <svg className="guide-svg" viewBox="0 0 1000 400" role="img" aria-label="Two paths from the catalogue. Sell: public site, order, deliveries, dispatch. Cook: weekly menu, customer picks, kitchen, with the public menu reading the weekly menu." aria-describedby="c5">
      <defs><marker id="a5" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
      <text className="row" x="20" y="20">SELL</text>
      <rect className="hi" x="20" y="30" width="140" height="72" rx="16"/><text className="tb" x="36" y="60">Catalogue</text><text className="s" x="36" y="80">plans, sizes, prices</text>
      <rect className="bx" x="222" y="30" width="140" height="72" rx="16"/><text className="tb" x="238" y="60">Public site</text><text className="s" x="238" y="80">/plans, /plan</text>
      <rect className="bx" x="424" y="30" width="140" height="72" rx="16"/><text className="tb" x="440" y="60">Order</text><text className="s" x="440" y="80">price copied</text>
      <rect className="bx" x="626" y="30" width="140" height="72" rx="16"/><text className="tb" x="642" y="60">Deliveries</text><text className="s" x="642" y="80">one row per day</text>
      <rect className="bx" x="828" y="30" width="140" height="72" rx="16"/><text className="tb" x="844" y="60">Dispatch</text><text className="s" x="844" y="80">stops by area</text>
      <line className="ln" x1="160" y1="66" x2="220" y2="66" markerEnd="url(#a5)"/><text className="lab" x="191" y="58" textAnchor="middle">shown</text>
      <line className="ln" x1="362" y1="66" x2="422" y2="66" markerEnd="url(#a5)"/><text className="lab" x="392" y="58" textAnchor="middle">places</text>
      <line className="ln" x1="564" y1="66" x2="624" y2="66" markerEnd="url(#a5)"/><text className="lab" x="594" y="58" textAnchor="middle">creates</text>
      <line className="ln" x1="766" y1="66" x2="826" y2="66" markerEnd="url(#a5)"/><text className="lab" x="796" y="58" textAnchor="middle">feeds</text>
    
      <text className="row" x="20" y="150">COOK</text>
      <rect className="hi" x="20" y="160" width="140" height="72" rx="16"/><text className="tb" x="36" y="190">Catalogue</text><text className="s" x="36" y="210">dishes and recipes</text>
      <rect className="bx" x="222" y="160" width="140" height="72" rx="16"/><text className="tb" x="238" y="190">Weekly menu</text><text className="s" x="238" y="210">draft, then released</text>
      <rect className="bx" x="424" y="160" width="140" height="72" rx="16"/><text className="tb" x="440" y="190">Customer picks</text><text className="s" x="440" y="210">one dish per meal</text>
      <rect className="bx" x="626" y="160" width="140" height="72" rx="16"/><text className="tb" x="642" y="190">Kitchen</text><text className="s" x="642" y="210">prep, nutrition, cost</text>
      <line className="ln" x1="160" y1="196" x2="220" y2="196" markerEnd="url(#a5)"/><text className="lab" x="191" y="188" textAnchor="middle">fills</text>
      <line className="ln" x1="362" y1="196" x2="422" y2="196" markerEnd="url(#a5)"/><text className="lab" x="392" y="188" textAnchor="middle">released</text>
      <line className="ln" x1="564" y1="196" x2="624" y2="196" markerEnd="url(#a5)"/><text className="lab" x="594" y="188" textAnchor="middle">counts</text>
      <rect className="bx" x="222" y="290" width="140" height="72" rx="16"/><text className="tb" x="238" y="320">Public /menu</text><text className="s" x="238" y="340">this week, by meal</text>
      <line className="ln" x1="292" y1="232" x2="292" y2="288" markerEnd="url(#a5)"/><text className="lab" x="302" y="264">reads released week</text>
    </svg>
  );
}
