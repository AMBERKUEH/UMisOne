"""Live city discovery starts with an empty database and never seeds destinations."""
import os
from uuid import uuid4

import pytest


@pytest.mark.skipif(os.getenv('RUN_LIVE_DISCOVERY') != '1', reason='Calls the real LLM and geographic services.')
@pytest.mark.parametrize('city,country', [('Zurich', 'CH'), ('Vienna', 'AT')])
def test_new_city_without_seeded_catalog(request, monkeypatch, city, country):
    from app import config
    key = os.getenv('LLM_API_KEY')
    assert key
    client = request.getfixturevalue('client')
    monkeypatch.setenv('LLM_API_KEY', key)
    credentials = {'email': uuid4().hex + '@example.org', 'password': uuid4().hex}
    assert client.post('/auth/register', json=credentials).status_code == 201
    tokens = client.post('/auth/login', json=credentials).json()
    headers = {'Authorization': 'Bearer ' + tokens['access_token']}
    assert client.get('/destinations', headers=headers).json() == []
    trip = client.post('/trips', headers=headers, json={}).json()
    result = client.post('/trips/' + trip['id'] + '/messages', headers=headers,
                         json={'content': f'We are 3 people starting in {city}. Suggest a lake or mountain day trip.'})
    assert result.status_code == 200, result.text
    data = result.json()
    assert data['party_size'] == 3
    assert data['origin'].casefold() == city.casefold()
    assert data['suggestions'], 'A new supported city must discover real destinations without a manual import.'
    assert all(row['country'] == country and row['latitude'] is not None for row in data['suggestions'])
    assert all('https://www.geonames.org/' in row['description'] for row in data['suggestions'])
    picked = data['suggestions'][0]
    assert client.get('/destinations/' + picked['id'], headers=headers).json() == picked
    selected = client.patch('/trips/' + trip['id'], headers=headers,
                            json={'destination_id': picked['id'], 'expected_revision': data['revision']})
    assert selected.status_code == 200, selected.text
    assert selected.json()['destination_id'] == picked['id']
