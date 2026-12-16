import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  ChefHat,
  ClipboardList,
  Clock3,
  LayoutDashboard,
  Menu,
  PackageCheck,
  Plus,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import { api, formatDate, formatDateTime, formatQuantity, localDateKey } from './api.js';

const pluralRules = new Intl.PluralRules('ru');

function countLabel(count, forms) {
  return `${count} ${forms[pluralRules.select(count)]}`;
}

const navigation = [
  { id: 'dashboard', label: 'Обзор', icon: LayoutDashboard },
  { id: 'deliveries', label: 'Поставки', icon: PackageCheck },
  { id: 'stock', label: 'Склад', icon: Boxes },
  { id: 'orders', label: 'Заказы', icon: ShoppingCart },
  { id: 'dishes', label: 'Блюда', icon: ChefHat },
];

const pageTitles = {
  dashboard: ['Обзор склада', 'Актуальное состояние продуктов и меню'],
  deliveries: ['Поставки', 'Регистрация новых партий продуктов'],
  stock: ['Склад', 'Остатки по продуктам и партиям'],
  orders: ['Заказы', 'Проверка рецептур и FEFO-списание'],
  dishes: ['Блюда', 'Доступность меню и стоп-лист'],
};

function useRemote(load, dependencies = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: null }));
    load()
      .then((data) => active && setState({ loading: false, data, error: null }))
      .catch((error) => active && setState({ loading: false, data: null, error }));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);
  return state;
}

function PageState({ state, children }) {
  if (state.loading) {
    return (
      <div className="state-card" role="status">
        <RefreshCw className="spin" size={22} /> Загружаем данные…
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="state-card state-card--error" role="alert">
        <AlertTriangle size={22} /> {state.error.message}
      </div>
    );
  }
  return children(state.data);
}

function StatusBadge({ status }) {
  const labels = {
    fresh: 'В норме',
    expiring: 'Скоро истекает',
    expired: 'Просрочено',
    available: 'Доступно',
    stopped: 'Стоп-лист',
  };
  return <span className={`status status--${status}`}>{labels[status] || status}</span>;
}

function Empty({ title, text }) {
  return (
    <div className="empty" role="status" aria-live="polite">
      <ClipboardList size={28} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

function Dashboard({ revision, onNavigate }) {
  const state = useRemote(
    async () => {
      const [stock, batches, stopList, recommendations, deliveries] = await Promise.all([
        api('/stock'),
        api('/stock/batches'),
        api('/stop-list'),
        api('/recommendations'),
        api('/deliveries'),
      ]);
      return { stock, batches, stopList, recommendations, deliveries };
    },
    [revision],
  );

  return (
    <PageState state={state}>
      {({ stock, batches, stopList, recommendations, deliveries }) => {
        const total = stock.reduce((sum, item) => sum + item.availableQuantity, 0);
        const expiring = batches.filter((batch) => batch.status === 'expiring');
        const today = localDateKey();
        const todayDeliveries = deliveries.filter(
          (delivery) => localDateKey(new Date(delivery.receivedAt)) === today,
        );
        return (
          <>
            <section className="metrics" aria-label="Сводные показатели">
              <Metric icon={Boxes} label="Общий остаток" value={formatQuantity(total, 'кг')} tone="primary" />
              <Metric icon={Clock3} label="Истекает" value={countLabel(expiring.length, { one: 'партия', few: 'партии', many: 'партий' })} tone="warning" />
              <Metric icon={AlertTriangle} label="Стоп-лист" value={countLabel(stopList.length, { one: 'блюдо', few: 'блюда', many: 'блюд' })} tone="danger" />
              <Metric icon={PackageCheck} label="Поставки сегодня" value={todayDeliveries.length} tone="info" />
            </section>

            <div className="dashboard-grid">
              <section className="panel panel--wide">
                <PanelHeader title="Сроки требуют внимания" action="Открыть склад" onAction={() => onNavigate('stock')} />
                {expiring.length ? (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Продукт</th><th>Партия</th><th>Остаток</th><th>Годен до</th><th>Статус</th></tr></thead>
                      <tbody>
                        {expiring.slice(0, 6).map((batch) => (
                          <tr key={batch.id}>
                            <td><strong>{batch.productName}</strong></td>
                            <td>{batch.deliveryNumber}</td>
                            <td>{formatQuantity(batch.remainingQuantity, batch.unit)}</td>
                            <td>{formatDate(batch.expiresAt)}</td>
                            <td><StatusBadge status={batch.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <Empty title="Срочных партий нет" text="Все продукты имеют достаточный срок годности" />}
              </section>

              <section className="panel">
                <PanelHeader title="Горячие предложения" icon={Sparkles} />
                {recommendations.length ? (
                  <div className="list">
                    {recommendations.slice(0, 4).map((item) => (
                      <div className="list-item" key={item.dishId}>
                        <div><strong>{item.dishName}</strong><span>{item.reason}</span></div>
                        <span className="number-chip">до {item.possiblePortions}</span>
                      </div>
                    ))}
                  </div>
                ) : <Empty title="Рекомендаций нет" text="Нет доступных блюд со срочными продуктами" />}
              </section>

              <section className="panel">
                <PanelHeader title="Стоп-лист" action="Все блюда" onAction={() => onNavigate('dishes')} />
                {stopList.length ? (
                  <div className="list">
                    {stopList.slice(0, 4).map((dish) => (
                      <div className="list-item" key={dish.id}>
                        <div><strong>{dish.name}</strong><span>{dish.missing.map((item) => item.productName).join(', ')}</span></div>
                        <StatusBadge status="stopped" />
                      </div>
                    ))}
                  </div>
                ) : <Empty title="Стоп-лист пуст" text="Все блюда доступны для заказа" />}
              </section>
            </div>
          </>
        );
      }}
    </PageState>
  );
}

function Metric({ icon: Icon, label, value, tone }) {
  return (
    <article className="metric">
      <span className={`metric__icon metric__icon--${tone}`}><Icon size={22} aria-hidden="true" /></span>
      <div><span>{label}</span><strong>{value}</strong></div>
    </article>
  );
}

function PanelHeader({ title, action, onAction, icon: Icon }) {
  return (
    <header className="panel__header">
      <h2>{Icon && <Icon size={19} aria-hidden="true" />}{title}</h2>
      {action && <button className="link-button" onClick={onAction}>{action}</button>}
    </header>
  );
}

function Deliveries({ revision, onChanged }) {
  const state = useRemote(async () => {
    const [products, deliveries] = await Promise.all([api('/products'), api('/deliveries')]);
    return { products, deliveries };
  }, [revision]);
  const today = localDateKey();
  const [form, setForm] = useState({ number: '', receivedAt: today, items: [{ productId: '', quantity: '', expiresAt: '' }] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function updateItem(index, field, value, products) {
    setForm((current) => {
      const items = current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item);
      if (field === 'productId' && value) {
        const product = products.find((entry) => entry.id === Number(value));
        if (product && current.receivedAt && !items[index].expiresAt) {
          const date = new Date(`${current.receivedAt}T00:00:00`);
          date.setDate(date.getDate() + product.defaultShelfLifeDays);
          items[index].expiresAt = localDateKey(date);
        }
      }
      return { ...current, items };
    });
  }

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await api('/deliveries', { method: 'POST', body: JSON.stringify(form) });
      setForm({ number: '', receivedAt: today, items: [{ productId: '', quantity: '', expiresAt: '' }] });
      onChanged('Поставка зарегистрирована');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PageState state={state}>
      {({ products, deliveries }) => (
        <div className="split-layout">
          <section className="panel form-panel">
            <PanelHeader title="Новая поставка" />
            <form onSubmit={submit}>
              <div className="form-grid">
                <label>Номер поставки<input required value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="Например, FL-1042" /></label>
                <label>Дата поступления<input required type="date" value={form.receivedAt} onChange={(e) => setForm({ ...form, receivedAt: e.target.value })} /></label>
              </div>
              <div className="form-section-title"><strong>Позиции</strong><span>{form.items.length}</span></div>
              {form.items.map((item, index) => (
                <div className="delivery-row" key={index}>
                  <label>Продукт<select required value={item.productId} onChange={(e) => updateItem(index, 'productId', e.target.value, products)}><option value="">Выберите продукт</option>{products.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.unit}</option>)}</select></label>
                  <label>Количество<input required min="0.001" step="0.001" type="number" value={item.quantity} onChange={(e) => updateItem(index, 'quantity', e.target.value, products)} /></label>
                  <label>Годен до<input required type="date" value={item.expiresAt} onChange={(e) => updateItem(index, 'expiresAt', e.target.value, products)} /></label>
                  {form.items.length > 1 && <button type="button" className="icon-button icon-button--danger" aria-label="Удалить позицию" onClick={() => setForm({ ...form, items: form.items.filter((_, itemIndex) => itemIndex !== index) })}><X size={18} /></button>}
                </div>
              ))}
              <button type="button" className="secondary-button" onClick={() => setForm({ ...form, items: [...form.items, { productId: '', quantity: '', expiresAt: '' }] })}><Plus size={18} />Добавить позицию</button>
              {error && <div className="form-error" role="alert"><AlertTriangle size={18} />{error}</div>}
              <button className="primary-button full-button" disabled={submitting}>{submitting ? 'Сохраняем…' : 'Зарегистрировать поставку'}</button>
            </form>
          </section>

          <section className="panel">
            <PanelHeader title="Последние поставки" />
            {deliveries.length ? <div className="list">{deliveries.map((delivery) => <div className="list-item" key={delivery.id}><div><strong>{delivery.number}</strong><span>{formatDate(delivery.receivedAt)} · {countLabel(delivery.batchCount, { one: 'партия', few: 'партии', many: 'партий' })}</span></div><span className="number-chip">{formatQuantity(delivery.totalQuantity, 'кг')}</span></div>)}</div> : <Empty title="Поставок пока нет" text="Создайте первую поставку в форме" />}
          </section>
        </div>
      )}
    </PageState>
  );
}

function Stock({ revision }) {
  const state = useRemote(async () => {
    const [stock, batches] = await Promise.all([api('/stock'), api('/stock/batches')]);
    return { stock, batches };
  }, [revision]);
  const [filter, setFilter] = useState('all');

  return (
    <PageState state={state}>
      {({ stock, batches }) => {
        const filtered = filter === 'all' ? batches : batches.filter((batch) => batch.status === filter);
        return <div className="stack">
          <section className="stock-cards">{stock.map((item) => <article className="stock-card" key={item.id}><div><strong>{item.name}</strong><span>Ближайший срок: {formatDate(item.nextExpiry)}</span></div><b>{formatQuantity(item.availableQuantity, item.unit)}</b>{item.expiredQuantity > 0 && <small>Просрочено: {formatQuantity(item.expiredQuantity, item.unit)}</small>}</article>)}</section>
          <section className="panel">
            <header className="panel__header panel__header--responsive"><h2>Партии продуктов</h2><div className="filter-tabs" role="tablist" aria-label="Фильтр партий">{[['all','Все'],['fresh','В норме'],['expiring','Истекают'],['expired','Просрочены']].map(([id,label]) => <button key={id} role="tab" aria-selected={filter===id} className={filter===id?'active':''} onClick={() => setFilter(id)}>{label}</button>)}</div></header>
            <div className="table-wrap"><table><thead><tr><th>Продукт</th><th>Поставка</th><th>Поступило</th><th>Остаток</th><th>Годен до</th><th>Статус</th></tr></thead><tbody>{filtered.map((batch) => <tr key={batch.id}><td><strong>{batch.productName}</strong></td><td>{batch.deliveryNumber}</td><td>{formatQuantity(batch.initialQuantity, batch.unit)}</td><td>{formatQuantity(batch.remainingQuantity, batch.unit)}</td><td>{formatDate(batch.expiresAt)}</td><td><StatusBadge status={batch.status} /></td></tr>)}</tbody></table></div>
          </section>
        </div>;
      }}
    </PageState>
  );
}

function Orders({ revision, onChanged }) {
  const state = useRemote(async () => {
    const [dishes, orders] = await Promise.all([api('/dishes'), api('/orders')]);
    return { dishes, orders };
  }, [revision]);
  const [items, setItems] = useState([{ dishId: '', quantity: 1 }]);
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFailure(null);
    try {
      const result = await api('/orders', { method: 'POST', body: JSON.stringify({ items }) });
      setItems([{ dishId: '', quantity: 1 }]);
      onChanged(`Заказ №${result.id} создан, продукты списаны по FEFO`);
    } catch (error) {
      setFailure(error);
    } finally {
      setSubmitting(false);
    }
  }

  return <PageState state={state}>{({ dishes, orders }) => <div className="split-layout">
    <section className="panel form-panel"><PanelHeader title="Новый заказ" /><form onSubmit={submit}><p className="helper">Система сначала проверит весь заказ. При нехватке остатки не изменятся.</p>{items.map((item,index) => <div className="order-row" key={index}><label>Блюдо<select required value={item.dishId} onChange={(e) => setItems(items.map((entry,i) => i===index?{...entry,dishId:e.target.value}:entry))}><option value="">Выберите блюдо</option>{dishes.map((dish) => <option value={dish.id} key={dish.id}>{dish.name} · доступно до {dish.possiblePortions}</option>)}</select></label><label>Порции<input required type="number" min="1" step="1" value={item.quantity} onChange={(e) => setItems(items.map((entry,i) => i===index?{...entry,quantity:e.target.value}:entry))} /></label>{items.length>1&&<button type="button" className="icon-button icon-button--danger" aria-label="Удалить блюдо" onClick={() => setItems(items.filter((_,i)=>i!==index))}><X size={18}/></button>}</div>)}<button type="button" className="secondary-button" onClick={() => setItems([...items,{dishId:'',quantity:1}])}><Plus size={18}/>Добавить блюдо</button>{failure&&<div className="order-failure" role="alert"><strong><AlertTriangle size={18}/>{failure.message}</strong>{failure.details?.map((item)=><span key={item.productId}>{item.productName}: нужно {formatQuantity(item.requiredQuantity,item.unit)}, доступно {formatQuantity(item.availableQuantity,item.unit)}</span>)}</div>}<button className="primary-button full-button" disabled={submitting}>{submitting?'Проверяем остатки…':'Создать заказ'}</button></form></section>
    <section className="panel"><PanelHeader title="История заказов" />{orders.length?<div className="list">{orders.map((order)=><div className="list-item list-item--order" key={order.id}><div><strong>Заказ №{order.id}</strong><span>{order.items.map((item)=>`${item.dishName} × ${item.quantity}`).join(', ')}</span><small>{formatDateTime(order.createdAt)}</small></div><span className="number-chip">{order.totalPortions} порц.</span></div>)}</div>:<Empty title="Заказов пока нет" text="Первый заказ появится здесь"/>}</section>
  </div>}</PageState>;
}

function Dishes({ revision }) {
  const state = useRemote(() => api('/dishes'), [revision]);
  return <PageState state={state}>{(dishes) => <div className="dish-grid">{dishes.map((dish) => <article className="dish-card" key={dish.id}><header><div><span>{dish.category}</span><h2>{dish.name}</h2></div><StatusBadge status={dish.available?'available':'stopped'} /></header><div className="recipe"><strong>На одну порцию</strong>{dish.recipe.map((item) => <div key={item.productId}><span>{item.productName}</span><b>{formatQuantity(item.quantity,item.unit)}</b></div>)}</div><footer>{dish.available?<><ChefHat size={18}/><span>Можно приготовить до <strong>{dish.possiblePortions}</strong> порций</span></>:<><AlertTriangle size={18}/><span>Не хватает: {dish.missing.map((item)=>item.productName).join(', ')}</span></>}</footer></article>)}</div>}</PageState>;
}

export function App() {
  const [page, setPage] = useState('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const [title, subtitle] = pageTitles[page];

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timeout);
  }, [notice]);

  const content = useMemo(() => {
    const changed = (message) => {
      setNotice(message);
      setRevision((value) => value + 1);
    };
    if (page === 'deliveries') return <Deliveries revision={revision} onChanged={changed} />;
    if (page === 'stock') return <Stock revision={revision} />;
    if (page === 'orders') return <Orders revision={revision} onChanged={changed} />;
    if (page === 'dishes') return <Dishes revision={revision} />;
    return <Dashboard revision={revision} onNavigate={setPage} />;
  }, [page, revision]);

  function navigate(nextPage) {
    setPage(nextPage);
    setMobileOpen(false);
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'sidebar--open' : ''}`}>
        <div className="brand"><div><strong>RestStock</strong></div><button className="sidebar-close" aria-label="Закрыть меню" onClick={() => setMobileOpen(false)}><X size={22}/></button></div>
        <nav aria-label="Основная навигация">{navigation.map(({id,label,icon:Icon}) => <button key={id} className={page===id?'active':''} aria-current={page===id?'page':undefined} onClick={() => navigate(id)}><Icon size={20}/><span>{label}</span></button>)}</nav>
      </aside>
      {mobileOpen && <button className="backdrop" aria-label="Закрыть меню" onClick={() => setMobileOpen(false)} />}
      <main>
        <header className="topbar"><div className="topbar__title"><button className="menu-button" aria-label="Открыть меню" onClick={() => setMobileOpen(true)}><Menu size={22}/></button><div><h1>{title}</h1><p>{subtitle}</p></div></div><div className="topbar__actions">{page!=='deliveries'&&<button className="primary-button" onClick={() => navigate('deliveries')}><Plus size={18}/>Добавить поставку</button>}</div></header>
        <div className="page-content" key={page}>{content}</div>
      </main>
      {notice && <div className="toast" role="status"><PackageCheck size={20}/>{notice}</div>}
    </div>
  );
}

