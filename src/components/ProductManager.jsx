import { useState } from "react";
import { posApi } from "../api/posApi";
import FilterSelect from "./FilterSelect";
import Toast, { ToastContainer } from "./Toast";

const defaultSizeOptions = () => [
  { name: "Regular", mode: "BASE", amount: "" },
];

const defaultTemperatureOptions = () => ["Hot", "Iced"];

const defaultSweetnessOptions = () => ["100%", "75%", "50%", "0%"];

const emptyForm = {
  sku: "",
  name: "",
  price: "",
  stock: "",
  categoryId: "",
  active: true,
  customizable: false,
  sizeOption: true,
  temperatureOption: true,
  sweetnessOption: true,
  sizeOptions: defaultSizeOptions(),
  temperatureOptions: defaultTemperatureOptions(),
  sweetnessOptions: defaultSweetnessOptions(),
  mediumAddon: "15",
  largeAddon: "30",
  sameTemperaturePrice: true,
  hotPrice: "",
  icedPrice: "",
};

const parseSizeOptions = (product) => {
  if (product.sizeOptionsJson) {
    try {
      const parsed = JSON.parse(product.sizeOptionsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((option) => ({
          name: option.name || "",
          mode: option.mode || "ADDON",
          amount: option.amount == null ? "" : String(option.amount),
        }));
      }
    } catch {}
  }
  if (!product.customizable) return defaultSizeOptions();
  return [
    { name: "Regular", mode: "BASE", amount: "" },
    {
      name: "Medium",
      mode: "ADDON",
      amount: String(product.mediumAddon ?? 15),
    },
    {
      name: "Large",
      mode: "ADDON",
      amount: String(product.largeAddon ?? 30),
    },
  ];
};

const parseTemperatureOptions = (product) => {
  if (product.temperatureOptionsJson) {
    try {
      const parsed = JSON.parse(product.temperatureOptionsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const values = parsed
          .map((opt) => (opt === "Cold" ? "Iced" : opt))
          .filter((opt) => opt === "Hot" || opt === "Iced");
        if (values.length > 0) return values;
      }
    } catch {}
  }
  return defaultTemperatureOptions();
};

const parseSweetnessOptions = (product) => {
  if (product.sweetnessOptionsJson) {
    try {
      const parsed = JSON.parse(product.sweetnessOptionsJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((opt) => String(opt || ""));
      }
    } catch {}
  }
  return defaultSweetnessOptions();
};

const isPastryCategory = (categoryId, categories) =>
  categories.some(
    (category) =>
      String(category.id) === String(categoryId) &&
      category.categoryType === "PASTRY"
  );

const isAddonCategory = (categoryId, categories) =>
  categories.some(
    (category) =>
      String(category.id) === String(categoryId) &&
      category.categoryType === "ADDON"
  );

const isStockTrackedCategory = (categoryId, categories) => {
  if (!categoryId) return false;
  const category = categories.find(
    (item) => String(item.id) === String(categoryId)
  );
  return category?.categoryType === "PASTRY";
};

const isStockTrackedProduct = (product) =>
  product?.category?.categoryType === "PASTRY";

const isAddonProduct = (product) =>
  product?.category?.categoryType === "ADDON";

const buildPayload = (data, categories, forceAddon = false) => {
  const isPastry = isPastryCategory(data.categoryId, categories);
  const isAddon = forceAddon || isAddonCategory(data.categoryId, categories);
  const customizable = data.customizable && !isPastry && !isAddon;
  const stockTracked = isStockTrackedCategory(data.categoryId, categories);
  const temperatureOptions = (data.temperatureOptions || []).filter(
    (opt) => opt === "Hot" || opt === "Iced"
  );
  const bothTemperatures =
    !isPastry &&
    !isAddon &&
    temperatureOptions.includes("Hot") &&
    temperatureOptions.includes("Iced");
  const separateTemperaturePrice =
    bothTemperatures && data.sameTemperaturePrice === false;

  return {
    sku: data.sku.trim() || null,
    name: data.name.trim(),
    price: Number(data.price),
    stock: stockTracked ? Number(data.stock) : 999999,
    categoryId: data.categoryId ? Number(data.categoryId) : null,
    active: data.active,
    addon: isAddon,
    customizable,
    sizeOption: customizable && data.sizeOption !== false,
    // Temperature is configured separately from size/sweetness drink options.
    temperatureOption: !isPastry && !isAddon && temperatureOptions.length > 0,
    sweetnessOption: customizable && data.sweetnessOption !== false,
    sizeOptionsJson:
      customizable && data.sizeOption !== false
        ? JSON.stringify(
            (data.sizeOptions || []).map((option) => ({
              name: String(option.name || "").trim(),
              mode: option.mode === "BASE" ? "BASE" : "ADDON",
              amount: option.amount === "" ? null : Number(option.amount || 0),
            }))
          )
        : "[]",
    temperatureOptionsJson:
      !isPastry && !isAddon && temperatureOptions.length > 0
        ? JSON.stringify(temperatureOptions)
        : "[]",
    sweetnessOptionsJson:
      customizable && data.sweetnessOption !== false
        ? JSON.stringify(
            (data.sweetnessOptions || [])
              .map((option) => String(option || "").trim())
              .filter(Boolean)
          )
        : "[]",
    mediumAddon: customizable && data.sizeOption !== false ? Number(data.mediumAddon || 0) : 0,
    largeAddon:
      customizable && data.sizeOption !== false ? Number(data.largeAddon || 0) : 0,
    hotPrice:
      separateTemperaturePrice && data.hotPrice !== ""
        ? Number(data.hotPrice)
        : null,
    icedPrice:
      separateTemperaturePrice && data.icedPrice !== ""
        ? Number(data.icedPrice)
        : null,
  };
};

function ProductFields({
  data,
  onChange,
  isPastry,
  isAddon,
  onSizeOptionChange,
  onAddSizeOption,
  onRemoveSizeOption,
  onToggleTemperatureOption,
  onSweetnessOptionChange,
  onAddSweetnessOption,
  onRemoveSweetnessOption,
}) {
  return (
    <>
      <label className="field">
        <span>SKU (optional)</span>
        <input
          name="sku"
          className="input"
          placeholder="e.g. COF-001"
          value={data.sku}
          onChange={onChange}
        />
      </label>
      <label className="field">
        <span>Product Name</span>
        <input
          name="name"
          className="input"
          placeholder="e.g. Spanish Latte"
          value={data.name}
          onChange={onChange}
          required
        />
      </label>
      {!isAddon && (
        <div className="field">
          <span>Category</span>
          <FilterSelect
            value={data.categoryId}
            ariaLabel="Category"
            onChange={(value) =>
              onChange({
                target: { name: "categoryId", value, type: "select-one" },
              })
            }
            options={[
              { value: "", label: "Uncategorized" },
              ...data.categories.map((category) => ({
                value: String(category.id),
                label: category.name,
              })),
            ]}
          />
        </div>
      )}
      {isAddon ? (
        <label className="field">
          <span>Base Price (₱)</span>
          <input
            name="price"
            type="number"
            step="0.01"
            min="0"
            className="input"
            placeholder="0.00"
            value={data.price}
            onChange={onChange}
            required
          />
        </label>
      ) : (
        <div className="two-col">
          <label className="field">
            <span>Base Price (₱)</span>
            <input
              name="price"
              type="number"
              step="0.01"
              min="0"
              className="input"
              placeholder="0.00"
              value={data.price}
              onChange={onChange}
              required
            />
          </label>
          <label className="field">
            <span>Stock</span>
            {isStockTrackedCategory(data.categoryId, data.categories) ? (
              <input
                name="stock"
                type="number"
                min="0"
                className="input"
                placeholder="0"
                value={data.stock}
                onChange={onChange}
                required
              />
            ) : (
              <div className="input staff-status">N/A</div>
            )}
          </label>
        </div>
      )}
      {!isPastry && !isAddon && (
        <>
          <div className="size-options-editor">
            <div className="size-options-head">
              <strong>Temperature</strong>
              <span className="muted" style={{ fontSize: "0.85rem" }}>
                Select at least 1
              </span>
            </div>
            <div className="option-checks">
              {["Hot", "Iced"].map((temp) => (
                <label className="checkbox-field" key={temp}>
                  <input
                    type="checkbox"
                    checked={(data.temperatureOptions || []).includes(temp)}
                    onChange={() => onToggleTemperatureOption(temp)}
                  />
                  <span>{temp}</span>
                </label>
              ))}
            </div>
            {(data.temperatureOptions || []).length === 0 && (
              <p className="muted" style={{ marginTop: "0.5rem" }}>
                Choose at least one temperature option.
              </p>
            )}
            {(data.temperatureOptions || []).includes("Hot") &&
              (data.temperatureOptions || []).includes("Iced") && (
                <>
                  <label className="checkbox-field" style={{ marginTop: "0.65rem" }}>
                    <input
                      name="sameTemperaturePrice"
                      type="checkbox"
                      checked={data.sameTemperaturePrice !== false}
                      onChange={onChange}
                    />
                    <span>Hot and Iced have the same price</span>
                  </label>
                  {data.sameTemperaturePrice === false && (
                    <div className="two-col" style={{ marginTop: "0.65rem" }}>
                      <label className="field">
                        <span>Hot Price (₱)</span>
                        <input
                          name="hotPrice"
                          type="number"
                          step="0.01"
                          min="0"
                          className="input"
                          placeholder="0.00"
                          value={data.hotPrice}
                          onChange={onChange}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>Iced Price (₱)</span>
                        <input
                          name="icedPrice"
                          type="number"
                          step="0.01"
                          min="0"
                          className="input"
                          placeholder="0.00"
                          value={data.icedPrice}
                          onChange={onChange}
                          required
                        />
                      </label>
                    </div>
                  )}
                </>
              )}
          </div>

          <label className="checkbox-field">
            <input
              name="customizable"
              type="checkbox"
              checked={data.customizable}
              onChange={onChange}
            />
            <span>Enable Drink Options (Sizes, Sweetness)</span>
          </label>
          {data.customizable && (
            <>
              <div className="option-checks">
                <label className="checkbox-field">
                  <input
                    name="sizeOption"
                    type="checkbox"
                    checked={data.sizeOption !== false}
                    onChange={onChange}
                  />
                  <span>Size</span>
                </label>
                <label className="checkbox-field">
                  <input
                    name="sweetnessOption"
                    type="checkbox"
                    checked={data.sweetnessOption !== false}
                    onChange={onChange}
                  />
                  <span>Sweetness</span>
                </label>
              </div>
              {data.sizeOption !== false && (
                <div className="size-options-editor">
                  <div className="size-options-head">
                    <strong>Size Options</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={onAddSizeOption}
                    >
                      Add Size
                    </button>
                  </div>
                  {data.sizeOptions.length === 0 ? (
                    <p className="muted">No size options yet.</p>
                  ) : (
                    data.sizeOptions.map((option, index) => (
                      <div className="size-option-row" key={index}>
                        <input
                          className="input"
                          placeholder="Name (e.g. Large)"
                          value={option.name}
                          onChange={(e) =>
                            onSizeOptionChange(index, "name", e.target.value)
                          }
                          required
                        />
                        <FilterSelect
                          value={option.mode}
                          ariaLabel="Size Option Type"
                          onChange={(value) =>
                            onSizeOptionChange(index, "mode", value)
                          }
                          options={[
                            { value: "BASE", label: "Static Price" },
                            { value: "ADDON", label: "Add-on" },
                          ]}
                        />
                        <input
                          className="input"
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder={
                            option.mode === "BASE" ? data.price || "Base" : "0.00"
                          }
                          value={option.amount}
                          onChange={(e) =>
                            onSizeOptionChange(index, "amount", e.target.value)
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => onRemoveSizeOption(index)}
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                  <p className="muted size-options-hint">
                    <strong>Static Price</strong> sets the final price (e.g.
                    Standard 95). <strong>Add-on</strong> is added to the base
                    price (e.g. Large +20).
                  </p>
                </div>
              )}
              {data.sweetnessOption !== false && (
                <div className="size-options-editor">
                  <div className="size-options-head">
                    <strong>Sweetness Options</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={onAddSweetnessOption}
                    >
                      Add Sweetness
                    </button>
                  </div>
                  {(data.sweetnessOptions || []).length === 0 ? (
                    <p className="muted">No sweetness options yet.</p>
                  ) : (
                    (data.sweetnessOptions || []).map((option, index) => (
                      <div className="sweetness-option-row" key={index}>
                        <input
                          className="input"
                          placeholder="e.g. 100%"
                          value={option}
                          onChange={(e) =>
                            onSweetnessOptionChange(index, e.target.value)
                          }
                          required
                        />
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => onRemoveSweetnessOption(index)}
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                  <p className="muted size-options-hint">
                    Enter sweetness levels as percentages (e.g. 100%, 75%, 50%,
                    0%).
                  </p>
                </div>
              )}
            </>
          )}
        </>
      )}
      <label className="checkbox-field">
        <input
          name="active"
          type="checkbox"
          checked={data.active}
          onChange={onChange}
        />
        <span>Active (visible on menu)</span>
      </label>
    </>
  );
}

export default function ProductManager({ products, categories, onRefresh }) {
  const [formData, setFormData] = useState(emptyForm);
  const [editData, setEditData] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [addMode, setAddMode] = useState("product"); // "product" | "addon"
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editError, setEditError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showCategoryOrder, setShowCategoryOrder] = useState(false);
  const [categoryOrder, setCategoryOrder] = useState([]);
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderError, setOrderError] = useState("");

  const applyFieldChange = (prev, e) => {
    const { name, value, type, checked } = e.target;
    const next = {
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    };
    if (name === "customizable" && checked) {
      // Enabling drink options turns on the Size and Sweetness sub-options,
      // but must not touch the Temperature selection.
      next.sizeOption = true;
      next.sweetnessOption = true;
      if (prev.sizeOptions.length === 0) {
        next.sizeOptions = defaultSizeOptions();
      }
      if (!prev.sweetnessOptions || prev.sweetnessOptions.length === 0) {
        next.sweetnessOptions = defaultSweetnessOptions();
      }
    }
    if (name === "sizeOption" || name === "sweetnessOption") {
      const sizeOption =
        name === "sizeOption" ? checked : prev.sizeOption !== false;
      const sweetnessOption =
        name === "sweetnessOption" ? checked : prev.sweetnessOption !== false;
      if (!sizeOption && !sweetnessOption) {
        next.customizable = false;
      }
    }
    if (name === "sameTemperaturePrice" && !checked) {
      if (!prev.hotPrice) next.hotPrice = prev.price || "";
      if (!prev.icedPrice) next.icedPrice = prev.price || "";
    }
    return next;
  };

  const handleChange = (e) => setFormData((prev) => applyFieldChange(prev, e));

  const handleEditChange = (e) => setEditData((prev) => applyFieldChange(prev, e));

  const updateSizeOption = (setter, index, key, value) =>
    setter((prev) => ({
      ...prev,
      sizeOptions: prev.sizeOptions.map((option, i) =>
        i === index ? { ...option, [key]: value } : option
      ),
    }));

  const addSizeOption = (setter) =>
    setter((prev) => ({
      ...prev,
      sizeOptions: [
        ...prev.sizeOptions,
        { name: "", mode: "ADDON", amount: "" },
      ],
    }));

  const removeSizeOption = (setter, index) =>
    setter((prev) => ({
      ...prev,
      sizeOptions: prev.sizeOptions.filter((_, i) => i !== index),
    }));

  const toggleTemperatureOption = (setter, temp) =>
    setter((prev) => {
      const current = prev.temperatureOptions || [];
      const exists = current.includes(temp);
      // Always keep at least one temperature selected.
      if (exists && current.length <= 1) {
        return prev;
      }
      return {
        ...prev,
        temperatureOptions: exists
          ? current.filter((item) => item !== temp)
          : [...current, temp],
      };
    });

  const updateSweetnessOption = (setter, index, value) =>
    setter((prev) => ({
      ...prev,
      sweetnessOptions: (prev.sweetnessOptions || []).map((option, i) =>
        i === index ? value : option
      ),
    }));

  const addSweetnessOption = (setter) =>
    setter((prev) => ({
      ...prev,
      sweetnessOptions: [...(prev.sweetnessOptions || []), ""],
    }));

  const removeSweetnessOption = (setter, index) =>
    setter((prev) => ({
      ...prev,
      sweetnessOptions: (prev.sweetnessOptions || []).filter(
        (_, i) => i !== index
      ),
    }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const isPastry = isPastryCategory(formData.categoryId, categories);
    const isAddon =
      addMode === "addon" || isAddonCategory(formData.categoryId, categories);
    if (!isPastry && !isAddon && !(formData.temperatureOptions || []).length) {
      setError("Select at least one temperature option (Hot or Iced).");
      return;
    }
    if (
      !isPastry &&
      !isAddon &&
      (formData.temperatureOptions || []).includes("Hot") &&
      (formData.temperatureOptions || []).includes("Iced") &&
      formData.sameTemperaturePrice === false &&
      (formData.hotPrice === "" || formData.icedPrice === "")
    ) {
      setError("Enter both Hot and Iced prices.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await posApi.createProduct(
        buildPayload(formData, categories, addMode === "addon")
      );
      closeAdd();
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingId) return;
    const isPastry = isPastryCategory(editData.categoryId, categories);
    const isAddon = isAddonCategory(editData.categoryId, categories);
    if (!isPastry && !isAddon && !(editData.temperatureOptions || []).length) {
      setEditError("Select at least one temperature option (Hot or Iced).");
      return;
    }
    if (
      !isPastry &&
      !isAddon &&
      (editData.temperatureOptions || []).includes("Hot") &&
      (editData.temperatureOptions || []).includes("Iced") &&
      editData.sameTemperaturePrice === false &&
      (editData.hotPrice === "" || editData.icedPrice === "")
    ) {
      setEditError("Enter both Hot and Iced prices.");
      return;
    }
    setSaving(true);
    setEditError("");
    try {
      await posApi.updateProduct(
        editingId,
        buildPayload(editData, categories)
      );
      closeEdit();
      await onRefresh();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openAdd = (mode = "product") => {
    const addonCategory = categories.find((c) => c.categoryType === "ADDON");
    setEditingId(null);
    setAddMode(mode);
    setFormData({
      ...emptyForm,
      categoryId: mode === "addon" && addonCategory ? String(addonCategory.id) : "",
      temperatureOptions: mode === "addon" ? [] : defaultTemperatureOptions(),
      temperatureOption: mode !== "addon",
      sizeOptions: mode === "addon" ? [] : defaultSizeOptions(),
      sweetnessOptions: mode === "addon" ? [] : defaultSweetnessOptions(),
    });
    setError("");
    setAdding(true);
  };

  const closeAdd = () => {
    setAdding(false);
    setFormData(emptyForm);
    setError("");
  };

  const startEdit = (product) => {
    setAdding(false);
    setEditingId(product.id);
    const stockTracked = product.category?.categoryType === "PASTRY";
    setEditData({
      sku: product.sku || "",
      name: product.name,
      price: String(product.price),
      stock: stockTracked ? String(product.stock ?? "") : "",
      categoryId: product.category?.id ? String(product.category.id) : "",
      active: Boolean(product.active),
      customizable:
        Boolean(product.customizable) &&
        (product.sizeOption !== false || product.sweetnessOption !== false),
      sizeOption: product.sizeOption !== false,
      temperatureOption: product.temperatureOption !== false,
      sweetnessOption: product.sweetnessOption !== false,
      sizeOptions: parseSizeOptions(product),
      temperatureOptions: parseTemperatureOptions(product),
      sweetnessOptions: parseSweetnessOptions(product),
      mediumAddon: String(product.mediumAddon ?? 15),
      largeAddon: String(product.largeAddon ?? 30),
      sameTemperaturePrice:
        product.hotPrice == null && product.icedPrice == null,
      hotPrice: product.hotPrice == null ? "" : String(product.hotPrice),
      icedPrice: product.icedPrice == null ? "" : String(product.icedPrice),
    });
    setEditError("");
  };

  const closeEdit = () => {
    setEditingId(null);
    setEditData(emptyForm);
    setEditError("");
  };

  const handleDelete = async (product) => {
    if (!product) return;
    setError("");
    setDeleting(true);
    try {
      await posApi.deleteProduct(product.id);
      if (editingId === product.id) closeEdit();
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteTarget(null);
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const openCategoryOrder = () => {
    setCategoryOrder([...categories]);
    setOrderError("");
    setShowCategoryOrder(true);
  };

  const closeCategoryOrder = () => {
    if (orderSaving) return;
    setShowCategoryOrder(false);
    setOrderError("");
  };

  const moveCategory = (index, direction) => {
    setCategoryOrder((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveCategoryOrder = async () => {
    setOrderSaving(true);
    setOrderError("");
    try {
      await posApi.reorderCategories(categoryOrder.map((category) => category.id));
      await onRefresh();
      setShowCategoryOrder(false);
    } catch (err) {
      setOrderError(err.message || "Failed to save category order.");
    } finally {
      setOrderSaving(false);
    }
  };

  const categoryRank = new Map(
    categories.map((category, index) => [String(category.id), index])
  );
  const sortProducts = (items) =>
    [...items].sort((left, right) => {
      const leftRank = categoryRank.has(String(left.category?.id))
        ? categoryRank.get(String(left.category?.id))
        : Number.MAX_SAFE_INTEGER;
      const rightRank = categoryRank.has(String(right.category?.id))
        ? categoryRank.get(String(right.category?.id))
        : Number.MAX_SAFE_INTEGER;
      return (
        leftRank - rightRank ||
        String(left.category?.name || "").localeCompare(
          String(right.category?.name || "")
        ) ||
        String(left.name || "").localeCompare(String(right.name || ""))
      );
    });

  const addonProducts = sortProducts(products.filter(isAddonProduct));
  const regularProducts = sortProducts(products.filter((p) => !isAddonProduct(p)));

  const renderProductRows = (rows, colSpan, { showCategory = true, emptyLabel = "No products found." } = {}) => {
    if (rows.length === 0) {
      return (
        <tr>
          <td colSpan={colSpan} className="center muted">
            {emptyLabel}
          </td>
        </tr>
      );
    }
    return rows.map((product) => (
      <tr key={product.id}>
        <td>{product.sku || "—"}</td>
        <td>{product.name}</td>
        {showCategory && (
          <td>{product.category?.name || "Uncategorized"}</td>
        )}
        <td>₱{Number(product.price).toFixed(2)}</td>
        <td>
          {product.customizable ? (
            <span className="badge info">
              {[
                product.sizeOption !== false && "Size",
                product.temperatureOption !== false && "Temp",
                product.sweetnessOption !== false && "Sweetness",
              ]
                .filter(Boolean)
                .join(" • ") || "Drink Options"}
            </span>
          ) : product.category?.categoryType === "ADDON" ? (
            <span className="badge success">Add-on</span>
          ) : (
            <span className="badge">Standard</span>
          )}
        </td>
        <td>{isStockTrackedProduct(product) ? product.stock : "N/A"}</td>
        <td>
          <span className={`badge ${product.active ? "success" : ""}`}>
            {product.active ? "Active" : "Inactive"}
          </span>
        </td>
        <td className="actions-cell">
          <div className="actions-cell-inner">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => startEdit(product)}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setError("");
                setDeleteTarget(product);
              }}
            >
              Delete
            </button>
          </div>
        </td>
      </tr>
    ));
  };

  return (
    <div className="manage-layout">
      {error && !adding && !editingId && !deleteTarget && (
        <ToastContainer>
          <Toast
            message={error}
            type="error"
            onClose={() => setError("")}
          />
        </ToastContainer>
      )}
      <section className="panel products-panel">
        <div className="section-heading">
          <h2>Products ({regularProducts.length})</h2>
          <div className="section-heading-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={openCategoryOrder}
            >
              Category Order
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openAdd("product")}>
              Add Product
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Name</th>
                <th>Category</th>
                <th>Base Price</th>
                <th>Options</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>{renderProductRows(regularProducts, 8)}</tbody>
          </table>
        </div>
      </section>

      <section className="panel products-panel" style={{ marginTop: "1rem" }}>
        <div className="section-heading">
          <h2>Add-ons ({addonProducts.length})</h2>
          <button type="button" className="btn btn-primary" onClick={() => openAdd("addon")}>
            Add Add-on
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Name</th>
                <th>Price</th>
                <th>Type</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {renderProductRows(addonProducts, 7, {
                showCategory: false,
                emptyLabel: "No add-ons yet.",
              })}
            </tbody>
          </table>
        </div>
      </section>

      {showCategoryOrder && (
        <div className="modal-backdrop">
          <div
            className="modal modal-compact"
          >
            <div className="modal-header">
              <h3>Category Order</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeCategoryOrder}
                disabled={orderSaving}
              >
                Close
              </button>
            </div>
            <p className="muted">
              Use the arrows to control which categories appear first in the
              products list and menu.
            </p>
            {orderError && <div className="alert error">{orderError}</div>}
            <div className="category-order-list">
              {categoryOrder.map((category, index) => (
                <div className="category-order-row" key={category.id}>
                  <div className="category-order-name">
                    <strong>{category.name}</strong>
                    <span className="badge">{category.categoryType || "DRINK"}</span>
                  </div>
                  <div className="category-order-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Move ${category.name} up`}
                      onClick={() => moveCategory(index, -1)}
                      disabled={index === 0 || orderSaving}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Move ${category.name} down`}
                      onClick={() => moveCategory(index, 1)}
                      disabled={
                        index === categoryOrder.length - 1 || orderSaving
                      }
                    >
                      ↓
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={closeCategoryOrder}
                disabled={orderSaving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={saveCategoryOrder}
                disabled={orderSaving}
              >
                {orderSaving ? "Saving..." : "Save Order"}
              </button>
            </div>
          </div>
        </div>
      )}

      {adding && (
        <div className="modal-backdrop">
          <div
            className="modal product-edit-modal"
          >
            <div className="modal-header">
              <h3>{addMode === "addon" ? "Add Add-on" : "Add Product"}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeAdd}
              >
                Close
              </button>
            </div>
            {error && <div className="alert error">{error}</div>}
            <form className="stack-form" onSubmit={handleSubmit}>
              <ProductFields
                data={{ ...formData, categories }}
                onChange={handleChange}
                isPastry={isPastryCategory(formData.categoryId, categories)}
                isAddon={
                  addMode === "addon" ||
                  isAddonCategory(formData.categoryId, categories)
                }
                onSizeOptionChange={(index, key, value) =>
                  updateSizeOption(setFormData, index, key, value)
                }
                onAddSizeOption={() => addSizeOption(setFormData)}
                onRemoveSizeOption={(index) =>
                  removeSizeOption(setFormData, index)
                }
                onToggleTemperatureOption={(temp) =>
                  toggleTemperatureOption(setFormData, temp)
                }
                onSweetnessOptionChange={(index, value) =>
                  updateSweetnessOption(setFormData, index, value)
                }
                onAddSweetnessOption={() => addSweetnessOption(setFormData)}
                onRemoveSweetnessOption={(index) =>
                  removeSweetnessOption(setFormData, index)
                }
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeAdd}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : addMode === "addon" ? "Add Add-on" : "Add Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (deleting) return;
            setDeleteTarget(null);
          }}
        >
          <div className="modal modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Confirm Delete Product</h3>
            </div>
            <p className="muted">
              Are you sure you want to delete{" "}
              <strong>{deleteTarget.name}</strong>? This action cannot be undone.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => handleDelete(deleteTarget)}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Delete Product"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingId && (
        <div className="modal-backdrop">
          <div
            className="modal product-edit-modal"
          >
            <div className="modal-header">
              <h3>
                {isAddonCategory(editData.categoryId, categories)
                  ? "Edit Add-on"
                  : "Edit Product"}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeEdit}
              >
                Close
              </button>
            </div>
            {editError && <div className="alert error">{editError}</div>}
            <form className="stack-form" onSubmit={handleEditSubmit}>
              <ProductFields
                data={{ ...editData, categories }}
                onChange={handleEditChange}
                isPastry={isPastryCategory(editData.categoryId, categories)}
                isAddon={isAddonCategory(editData.categoryId, categories)}
                onSizeOptionChange={(index, key, value) =>
                  updateSizeOption(setEditData, index, key, value)
                }
                onAddSizeOption={() => addSizeOption(setEditData)}
                onRemoveSizeOption={(index) =>
                  removeSizeOption(setEditData, index)
                }
                onToggleTemperatureOption={(temp) =>
                  toggleTemperatureOption(setEditData, temp)
                }
                onSweetnessOptionChange={(index, value) =>
                  updateSweetnessOption(setEditData, index, value)
                }
                onAddSweetnessOption={() => addSweetnessOption(setEditData)}
                onRemoveSweetnessOption={(index) =>
                  removeSweetnessOption(setEditData, index)
                }
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeEdit}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : "Update Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
